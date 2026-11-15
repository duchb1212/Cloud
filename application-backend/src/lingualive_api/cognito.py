"""Cognito access-token verifier. Fails closed; never trusts unverified claims."""
from __future__ import annotations

import asyncio

import jwt
from jwt import PyJWKClient

from .auth import Identity
from .errors import ApiError, unavailable
#new
from .persistence.errors import Conflict
from .persistence.repository import Scope  # KHỚP: xem ghi chú dưới


class CognitoVerifier:
    ready = True

    def __init__(self, region: str, pool_id: str, client_id: str):
        self.region = region
        self.issuer = f"https://cognito-idp.{region}.amazonaws.com/{pool_id}"
        self.client_id = client_id
        self._jwks = PyJWKClient(f"{self.issuer}/.well-known/jwks.json", cache_keys=True, lifespan=3600)

    @staticmethod
    def looks_like_jwt(token: str) -> bool:
        if token.count(".") != 2:
            return False
        try:
            return bool(jwt.get_unverified_header(token).get("kid"))
        except jwt.PyJWTError:
            return False

    def _verify(self, token: str) -> dict:
        key = self._jwks.get_signing_key_from_jwt(token).key
        claims = jwt.decode(token, key, algorithms=["RS256"], issuer=self.issuer,
                            options={"require": ["exp", "iss", "sub"], "verify_aud": False})
        if claims.get("token_use") != "access" or claims.get("client_id") != self.client_id:
            raise jwt.InvalidTokenError("wrong token_use or client_id")
        return claims

    async def verify_access_token(self, token: str) -> Identity:
        try:
            claims = await asyncio.to_thread(self._verify, token)
        except jwt.PyJWKClientConnectionError:
            raise unavailable() from None
        except jwt.PyJWTError:
            raise ApiError(401, "AUTH_REQUIRED", "The access token is invalid.") from None
        roles = ("admin",) if "admin" in claims.get("cognito:groups", []) else ("user",)
        return Identity("cognito:" + claims["sub"], roles), claims


class CombinedAuthenticator:
    """Cognito JWTs go to Cognito (no fallback to local); everything else to local auth."""

    def __init__(self, local, cognito, provisioner):
        self.local, self.cognito, self.provisioner = local, cognito, provisioner

    @property
    def ready(self):
        return self.local.ready

    def __getattr__(self, name):
        return getattr(self.local, name)

    async def verify_access_token(self, token):
        if self.cognito.looks_like_jwt(token):
            identity, claims = await self.cognito.verify_access_token(token)
            await asyncio.to_thread(self.provisioner.ensure, identity, claims, token, self.cognito.region)
            return identity
        return await self.local.verify_access_token(token)


class ProfileProvisioner:
    """Creates or repairs the profile row on a Cognito user's verified request."""

    def __init__(self, storage):
        self.repo, self.store = storage.repository, storage.store
        self._known = set()
        self._lookup_attempts: dict[str, float] = {}

    def _fetch_cognito_attributes(self, uid: str, token: str, region: str) -> dict[str, str]:
        if not token or not region:
            return {}
        import time
        now = time.monotonic()
        # Retry a failed lookup at most every 5 minutes per user.
        if now - self._lookup_attempts.get(uid, -1e9) < 300:
            return {}
        self._lookup_attempts[uid] = now
        try:
            import boto3
            from botocore.config import Config
            client = boto3.client("cognito-idp", region_name=region, config=Config(
                connect_timeout=2, read_timeout=3, retries={"max_attempts": 1}))
            resp = client.get_user(AccessToken=token)
            return {attr["Name"]: attr["Value"] for attr in resp.get("UserAttributes", []) if "Name" in attr and "Value" in attr}
        except Exception:
            return {}

    def ensure(self, identity, claims, token: str | None = None, region: str = ""):
        uid = identity.user_id
        if uid in self._known:
            return
        sub_part = uid.split(":", 1)[-1]
        raw_email = (claims.get("email") or claims.get("username") or "").strip()
        claim_name = (claims.get("name") or claims.get("given_name") or "").strip()
        email_verified = bool(claims.get("email_verified", False))

        scope = Scope("user", uid)
        existing = self.repo.get(Identity(uid, ("user",)), scope, "profile", uid)

        need_lookup = ("@" not in raw_email or raw_email.endswith("@cognito.invalid")) and (
            existing is None or existing.data.get("email", "").endswith("@cognito.invalid")
        )
        if need_lookup and claims.get("token_use") == "access" and token:
            attrs = self._fetch_cognito_attributes(uid, token, region)
            if attrs.get("email"):
                raw_email = attrs["email"].strip()
                email_verified = attrs.get("email_verified", "").lower() == "true"
            if attrs.get("name") and not claim_name:
                claim_name = attrs["name"].strip()

        real_email = raw_email if ("@" in raw_email and not raw_email.endswith("@cognito.invalid")) else None
        if real_email and "email_verified" not in claims:
            email_verified = True

        if existing:
            data = existing.data
            old_email = data.get("email", "")
            old_name = data.get("display_name", "")
            old_name_is_uuid = (not old_name) or old_name == sub_part or old_name == old_email.split("@")[0] and old_email.endswith("@cognito.invalid")
            needs_email_fix = bool(real_email and old_email != real_email)
            needs_name_fix = bool(old_name_is_uuid and (claim_name or real_email))
            if needs_email_fix or needs_name_fix or (real_email and email_verified and not data.get("email_verified")):
                new_email = real_email or old_email
                new_name = claim_name or (old_name if not old_name_is_uuid else new_email.split("@")[0][:60]) or "Người học"
                updated = {
                    **data,
                    "email": new_email,
                    "email_verified": True if real_email else data.get("email_verified", False),
                    "display_name": new_name,
                    "version": existing.revision + 1,
                }
                try:
                    self.repo.save(Identity(uid, ("user",)), scope, "profile", updated, expected_revision=existing.revision)
                except Conflict:
                    pass
            if not existing.data.get("email", "").endswith("@cognito.invalid") or real_email:
                self._known.add(uid)
            return

        email = real_email or (sub_part + "@cognito.invalid")
        display_name = claim_name or (real_email.split("@")[0][:60] if real_email else "Người học")
        profile = {
            "user_id": uid,
            "display_name": display_name,
            "email": email,
            "email_verified": bool(real_email and email_verified),
            "roles": ["user"],
            "permissions": [],
            "status": "active",
            "locale": "vi",
            "timezone": "Asia/Ho_Chi_Minh",
            "learning_language": "ja",
            "version": 1,
        }
        row, reference, _ = self.repo.rows(scope, "profile", profile, 1)
        try:
            self.store.transact([self.store.put_action(item) for item in (row, reference)])
        except Conflict:
            pass
        if real_email:
            self._known.add(uid)