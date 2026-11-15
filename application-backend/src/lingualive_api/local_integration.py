"""Opt-in loopback auth overlay. Original public contract bundle stays pinned."""
from collections import defaultdict, deque
from time import monotonic

from .contracts import strict_json
from .errors import ApiError
from .local_auth import COOKIE, REFRESH_SECONDS, LocalAuth
from .cognito import CognitoVerifier, CombinedAuthenticator, ProfileProvisioner
from .execution import database_call


def configure_local_integration(app):
    from .app import STATE, REQUEST_ID, json_response
    state = app[STATE]
    attempts = defaultdict(deque)
    anonymous = {"register", "login", "signup/confirm", "signup/resend", "password/forgot", "password/reset"}
    authenticated = {"verification/request": "verification_request", "verification/confirm": "verification_confirm",
                     "password/change": "password_change", "email/request": "email_request", "email/confirm": "email_confirm",
                     "logout-all": "logout_all"}
    routes = [(name, "POST") for name in anonymous | authenticated.keys() | {"refresh", "logout"}]
    routes += [("session", "GET")]

    async def auth_route(request):
        if request.headers.getall("X-Local-Client", []) != ["browser"]:
            raise ApiError(403, "FORBIDDEN", "Yêu cầu phải đến từ ứng dụng local.")
        auth, action = state["authenticator"], request.match_info["action"]
        body = {}
        if request.method == "POST":
            if len(attempts) > 1024:
                attempts.clear()
            queue, now = attempts[(request.remote, "anonymous" if action in anonymous else "account")], monotonic()
            while queue and now - queue[0] > 60:
                queue.popleft()
            if len(queue) >= (10 if action in anonymous else 60):
                raise ApiError(429, "RATE_LIMITED", "Bạn thử quá nhiều lần. Vui lòng chờ một phút.", retryable=True)
            queue.append(now)
            content = await request.read()
            if len(content) > 4096:
                raise ApiError(400, "VALIDATION_ERROR", "Biểu mẫu quá lớn.")
            if content:
                if request.content_type != "application/json":
                    raise ApiError(400, "VALIDATION_ERROR", "Cần JSON POST.")
                try:
                    body = strict_json(content)
                except (ValueError, UnicodeDecodeError):
                    raise ApiError(400, "VALIDATION_ERROR", "JSON không hợp lệ.") from None
        if action in anonymous:
            data = await database_call(getattr(auth, action.replace("/", "_")), body)
        elif action in {"session", "refresh"}:
            if action == "refresh":
                auth.fields(body, [])
            cookie = request.cookies.get(COOKIE)
            # A current access token must never act as a renewable cookie.
            def restore():
                if cookie:
                    row = auth.store.get(auth.session_key(cookie))
                    if row and "family_id" in row:
                        raise ApiError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập lại.")
                return auth.restore(cookie)
            data = await database_call(restore)
        elif action == "logout":
            auth.fields(body, [])
            await database_call(auth.logout, request.cookies.get(COOKIE))
            data = {"signed_out": True}
        else:
            values = request.headers.getall("Authorization", [])
            if len(values) != 1 or not values[0].startswith("Bearer "):
                raise ApiError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập.")
            actor = await auth.verify_access_token(values[0][7:])
            data = await database_call(getattr(auth, authenticated[action]), actor, body)
        refresh_token = data.pop("_refresh_token", None)
        response = json_response({"data": data, "request_id": request[REQUEST_ID]}, 201 if action == "register" else 200)
        if refresh_token and action != "register":
            response.set_cookie(COOKIE, refresh_token, httponly=True, samesite="Strict", path="/local-auth", max_age=REFRESH_SECONDS)
        elif data.get("signed_out"):
            response.del_cookie(COOKIE, path="/local-auth")
        return response

    for action, method in routes:
        app.router.add_route(method, "/local-auth/{action:" + action + "}", auth_route)

    async def upload_frame(request):
        if set(request.query):
            raise ApiError(400, "VALIDATION_ERROR", "Upload không nhận query parameters.")
        tokens = request.headers.getall("X-Upload-Token", [])
        if len(tokens) != 1:
            raise ApiError(403, "FORBIDDEN", "Thiếu quyền upload frame.")
        chunks, length = [], 0
        async for chunk in request.content.iter_chunked(65536):
            length += len(chunk)
            if length > 1048576:
                raise ApiError(413, "IMAGE_TOO_LARGE", "Frame vượt giới hạn 1 MiB.")
            chunks.append(chunk)
        content = b"".join(chunks)
        status = await database_call(state["media"].put_upload, request.match_info["upload_id"], tokens[0], content, request.content_type)
        return json_response(None, status)

    app.router.add_put("/local-uploads/{upload_id:[0-9a-fA-F-]{36}}", upload_frame)

    async def integration_context(application):
        local = LocalAuth(state["persistence"])
        cognito_cfg = state["settings"].cognito
        state["authenticator"] = (
            CombinedAuthenticator(local, CognitoVerifier(*cognito_cfg),
                                  ProfileProvisioner(state["persistence"])) if cognito_cfg else local)
        yield

    app.cleanup_ctx.append(integration_context)

