"""Provider-independent application wiring; identity is supplied separately.

Selecting a future cloud authenticator/storage adapter must not remove the
application handlers. Local authentication and local upload URLs stay explicit
adapters, rather than being the application's business layer.
"""
import asyncio
from contextlib import suppress
import json
from time import time
from uuid import uuid4

from aiohttp import web

from .auth import Identity
from .collections import CollectionService, OPERATIONS as COLLECTIONS
from .contracts import strict_json
from .execution import database_call
from .errors import ApiError
from .learning import LearningService, OPERATIONS as LEARNING, utc_now
from .lexicon import LexiconService
from .media import MediaService, OPERATIONS as MEDIA
from .persistence.catalog import Scope
from .persistence.dynamo import encode
from .rooms import RoomService, OPERATIONS as ROOMS, SERVICE as ROOM_SERVICE
from .shared_vocabulary import SharedVocabularyService, OPERATIONS as SHARED


def configure_application_integration(app):
    from .app import STATE, IDENTITY, Result
    state = app[STATE]
    owners = {**{name: "learning" for name in LEARNING}, **{name: "media" for name in MEDIA},
              **{name: "rooms" for name in ROOMS}, **{name: "collections" for name in COLLECTIONS},
              **{name: "shared_vocabulary" for name in SHARED}}

    async def business(request, body):
        operation = request.match_info.route.name
        args = [operation, request[IDENTITY], body, dict(request.match_info), dict(request.query), request.headers, request.path, request.method]
        service = owners[operation]
        if service == "media":
            args.append(request.headers.get("Origin") or str(request.url.origin()))
        data, status = await database_call(state[service].handle, *args)
        return Result(data, status)

    async def lookup(request, body):
        def resolve():
            if "result_id" in body:
                record = state["persistence"].repository.get_by_id(request[IDENTITY], "result", body["result_id"])
                if not record or record.data["session_id"] != body["session_id"]:
                    raise ApiError(400, "VALIDATION_ERROR", "Kết quả không thuộc phiên học đã chọn.")
                result = json.loads(state["persistence"].read_object(request[IDENTITY], record.scope, record.data["object_key"], max_bytes=1048576))
                paragraphs = result["ocr"]["paragraphs"]
                index = body["paragraph_index"]
                if index >= len(paragraphs) or paragraphs[index]["full_text"] != body["text"] or result["language"] != body["language"]:
                    raise ApiError(400, "VALIDATION_ERROR", "Nội dung tra từ không khớp đoạn OCR đã chọn.")
            return state["lexicon"].lookup(body)
        return Result(await database_call(resolve), 200)

    state["handlers"].update({name: business for name in owners})
    state["handlers"]["lookupLexicon"] = lookup

    async def authenticate_room_member(request, *, require_host=False):
        from .app import REQUEST_ID
        auth_headers = request.headers.getall("Authorization", [])
        if not auth_headers:
            raise ApiError(401, "AUTH_REQUIRED", "An access token is required.")
        pieces = auth_headers[0].split()
        if len(auth_headers) != 1 or len(pieces) != 2 or pieces[0].lower() != "bearer":
            raise ApiError(401, "AUTH_REQUIRED", "A Bearer access token is required.")
        identity = await state["authenticator"].verify_access_token(pieces[1])
        actor = Identity(identity.user_id, ("user",))
        room_id = request.match_info["room_id"]

        def check():
            room = state["persistence"].repository.get_by_id(ROOM_SERVICE, "room", room_id)
            if not room:
                raise ApiError(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.")
            member = state["rooms"].membership(actor, room_id)
            if not member or member.data.get("left_at") is not None:
                raise ApiError(403, "FORBIDDEN", "Bạn không phải thành viên phòng này.")
            if require_host and room.data.get("host_user_id") != actor.user_id:
                raise ApiError(403, "FORBIDDEN", "Chỉ chủ phòng mới được chia sẻ màn hình.")
            profile = state["persistence"].repository.get(ROOM_SERVICE, Scope("user", actor.user_id), "profile", actor.user_id)
            display_name = profile.data.get("display_name", "Người học") if profile else "Người học"
            return room, member, display_name

        room, member, display_name = await database_call(check)
        return actor, room_id, room, member, display_name, request[REQUEST_ID]

    async def room_live_get(request):
        from .app import json_response
        _, room_id, _, _, _, req_id = await authenticate_room_member(request)

        def load():
            store = state["persistence"].store
            pk = f"ROOM_LIVE#{room_id}"
            frame_row = store.get({"pk": pk, "sk": "FRAME"})
            msg_rows, _ = store.query(pk, "MSG#", limit=80)
            messages = [row["message"] for row in msg_rows if isinstance(row.get("message"), dict)]
            return {"frame": frame_row.get("payload") if frame_row else None, "messages": messages}

        data = await database_call(load)
        return json_response({"data": data, "request_id": req_id}, 200)

    async def room_frame_put(request):
        from .app import json_response
        _, room_id, room, _, _, req_id = await authenticate_room_member(request, require_host=True)
        if room.data.get("status") != "open":
            raise ApiError(409, "ROOM_CLOSED", "Phòng đã đóng.")
        raw = await request.read()
        if len(raw) > 350000:
            raise ApiError(413, "IMAGE_TOO_LARGE", "Frame chia sẻ quá lớn.")
        try:
            body = strict_json(raw) if raw else {}
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "VALIDATION_ERROR", "JSON không hợp lệ.") from None
        data_url = body.get("data_url") if isinstance(body, dict) else None
        payload = None
        if isinstance(data_url, str) and data_url.startswith("data:image/"):
            payload = {
                "data_url": data_url,
                "width": int(body.get("width") or 640),
                "height": int(body.get("height") or 360),
                "source_name": str(body.get("source_name") or "Màn hình chủ phòng")[:80],
                "updated_at": utc_now(),
            }

        def save():
            store = state["persistence"].store
            item = {
                "pk": f"ROOM_LIVE#{room_id}",
                "sk": "FRAME",
                "revision": 1,
                "payload": payload,
                "expires_at_s": int(time()) + (25 if payload else 5),
            }
            store.call("put_item", TableName=store.table, Item=encode(item))

        await database_call(save)
        return json_response({"data": {"accepted": True}, "request_id": req_id}, 200)

    async def room_chat_post(request):
        from .app import json_response
        actor, room_id, room, member, display_name, req_id = await authenticate_room_member(request)
        if room.data.get("status") != "open":
            raise ApiError(409, "ROOM_CLOSED", "Phòng đã đóng.")
        raw = await request.read()
        try:
            body = strict_json(raw) if raw else {}
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "VALIDATION_ERROR", "JSON không hợp lệ.") from None
        text = str(body.get("text", "") if isinstance(body, dict) else "").strip()
        if not 1 <= len(text) <= 500:
            raise ApiError(400, "VALIDATION_ERROR", "Tin nhắn cần từ 1 đến 500 ký tự.")
        now = utc_now()
        msg_id = str(uuid4())
        message = {
            "id": msg_id,
            "user_id": actor.user_id,
            "display_name": display_name,
            "room_role": member.data.get("room_role", "member"),
            "text": text,
            "created_at": now,
        }

        def save_msg():
            store = state["persistence"].store
            item = {
                "pk": f"ROOM_LIVE#{room_id}",
                "sk": f"MSG#{now}#{msg_id}",
                "revision": 1,
                "message": message,
                "expires_at_s": int(time()) + 86400,
            }
            store.call("put_item", TableName=store.table, Item=encode(item))

        await database_call(save_msg)
        return json_response({"data": message, "request_id": req_id}, 201)

    async def room_live_options(request):
        if request.headers.get("Origin") not in state["settings"].allowed_origins:
            raise ApiError(403, "FORBIDDEN", "Origin is not allowed.")
        return web.Response(
            status=204,
            headers={
                "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
                "Access-Control-Allow-Headers": "authorization,content-type,idempotency-key,x-request-id",
            },
        )

    app.router.add_get("/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/live", room_live_get)
    app.router.add_put("/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/frame", room_frame_put)
    app.router.add_post("/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/chat", room_chat_post)
    app.router.add_route("OPTIONS", "/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/live", room_live_options)
    app.router.add_route("OPTIONS", "/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/frame", room_live_options)
    app.router.add_route("OPTIONS", "/api/v1/rooms/{room_id:[0-9a-fA-F-]{36}}/chat", room_live_options)

    async def services_context(application):
        storage, settings = state["persistence"], state["settings"]
        state["lexicon"] = LexiconService(storage.settings.data_dir / "lexicon")
        learning = state["learning"] = LearningService(storage)
        learning.lexicon = state["lexicon"]
        learning.ocr_enabled = settings.ocr_enabled
        learning.ocr_languages = ("ja", "zh") if settings.ocr_chinese_service_url else ("ja",)
        media = state["media"] = MediaService(storage, learning, enabled=settings.ocr_enabled, languages=learning.ocr_languages)
        rooms = state["rooms"] = RoomService(storage, learning, media)
        state["collections"] = CollectionService(storage, learning, media)
        state["shared_vocabulary"] = SharedVocabularyService(storage, learning, media, rooms)
        yield

    app.cleanup_ctx.append(services_context)
    if state["settings"].ocr_enabled:
        async def worker_context(application):
            from .ocr_worker import RoutedOcrProvider, OcrWorker
            settings = state["settings"]
            async with RoutedOcrProvider(settings.ocr_service_url, settings.ocr_chinese_service_url, allow_test_provider=settings.environment == "test") as provider:
                state["ocr_worker"] = OcrWorker(state["media"], provider)
                worker = asyncio.create_task(state["ocr_worker"].run(), name="durable-ocr-worker")
                state["ocr_task"] = worker
                try:
                    yield
                finally:
                    worker.cancel()
                    with suppress(asyncio.CancelledError):
                        await worker
        app.cleanup_ctx.append(worker_context)
