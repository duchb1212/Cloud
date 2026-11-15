"""Provider-independent application wiring; identity is supplied separately.

Selecting a future cloud authenticator/storage adapter must not remove the
application handlers. Local authentication and local upload URLs stay explicit
adapters, rather than being the application's business layer.
"""
import asyncio
from contextlib import suppress
import json

from .collections import CollectionService, OPERATIONS as COLLECTIONS
from .execution import database_call
from .errors import ApiError
from .learning import LearningService, OPERATIONS as LEARNING
from .lexicon import LexiconService
from .media import MediaService, OPERATIONS as MEDIA
from .rooms import RoomService, OPERATIONS as ROOMS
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
