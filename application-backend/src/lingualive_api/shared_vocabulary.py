"""Room vocabulary uses the same resolved lexicon identities as personal words.

This service does not provide meeting media or pretend that room metadata is a
working Chime meeting. Learner routes must pass an identity without service-role
bypass, as the application dispatcher already does.
"""
from uuid import uuid4

from .errors import ApiError
from .learning import utc_now
from .persistence.catalog import Scope
from .persistence.errors import Conflict

OPERATIONS = ("listSharedVocabulary", "saveSharedVocabulary", "deleteSharedVocabulary")


class SharedVocabularyService:
    def __init__(self, storage, learning, media, rooms):
        self.storage, self.repo, self.store = storage, storage.repository, storage.store
        self.learning, self.media, self.rooms = learning, media, rooms

    def handle(self, operation, actor, body, params, query, headers, path, method):
        room = self.repo.get_by_id(actor, "room", params["room_id"])
        if not room:
            raise ApiError(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng học.")
        scope = Scope("room", room.identifier)
        self.repo.authorize(actor, scope, "shared_word")
        if operation == "listSharedVocabulary":
            records, cursor = self.repo.list(actor, scope, "shared_word", limit=int(query.get("limit", 20)), cursor=query.get("cursor"))
            return {"items": [record.data for record in records], "next_cursor": cursor}, 200
        if room.data["status"] != "open":
            if operation == "deleteSharedVocabulary":
                raise ApiError(403, "FORBIDDEN", "Phòng đã đóng; chỉ có thể xem từ vựng chung.")
            raise ApiError(409, "ROOM_CLOSED", "Phòng đã đóng; chỉ có thể xem từ vựng chung.")
        guards = self.repo.authorize(actor, scope, "shared_word", write=True)
        if operation == "deleteSharedVocabulary":
            old = self.repo.get(actor, scope, "shared_word", params["word_id"])
            if old:
                try:
                    self.repo.delete(actor, scope, "shared_word", old.identifier, expected_revision=old.revision)
                except Conflict:
                    raise ApiError(503, "PROVIDER_UNAVAILABLE", "Danh sách từ đang thay đổi. Hãy tải lại trước khi xóa.", retryable=True) from None
            return None, 204
        if body["language"] != room.data["language"]:
            raise ApiError(400, "VALIDATION_ERROR", "Ngôn ngữ của từ phải khớp với phòng học.")
        occurrence = body["occurrence"]
        if occurrence and occurrence["session_id"] != room.data["shared_session_id"]:
            raise ApiError(403, "FORBIDDEN", "Nguồn của từ không thuộc phiên học chung của phòng.")
        resolved = self.learning.resolve_word(actor, body)
        if occurrence:
            session = self.repo.get_by_id(actor, "session", occurrence["session_id"])
            result = self.repo.get_by_id(actor, "result", occurrence["result_id"])
            if not session or not result:
                raise ApiError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy nguồn OCR của từ.")
            guards += self.repo.authorize(actor, session.scope, "occurrence")
            guards.append(self.repo.raw(result.scope, "result", result.identifier))
        reservation = self.learning.reserve(actor, method, path, headers, body)
        if reservation.resource:
            old = self.repo.get(actor, scope, "shared_word", reservation.resource["id"])
            if not old:
                raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Từ của yêu cầu trước đã bị xóa; hãy gửi yêu cầu mới.")
            return old.data, 200
        try:
            word = {"word_id": str(uuid4()), "scope": "room", "owner_user_id": None, "room_id": room.identifier,
                    "created_by": actor.user_id, "language": body["language"], "entry_id": body["entry_id"],
                    "sense_id": body["sense_id"], "lemma": resolved["lemma"], "reading": resolved["reading"],
                    "meanings": resolved["meanings"], "version": 1, "created_at": utc_now()}
            unique = self.repo.uniqueness(scope, "shared_word", word)
            for attempt in range(2):
                reference = self.store.get(unique)
                existing = self.repo.get(actor, scope, "shared_word", reference["entity_id"]) if reference else None
                if reference and not existing:
                    raise ApiError(409, "VERSION_CONFLICT", "Danh sách từ vừa thay đổi; hãy tải lại.")
                value, status = (existing.data, 200) if existing else (word, 201)
                actions = [] if existing else self.media.rows(scope, "shared_word", word)
                actions += self.learning.occurrence_actions(actor, scope, value["word_id"], occurrence)
                actions += [self.store.check_action(item) for item in guards]
                if existing:
                    actions.append(self.media.guard(existing))
                try:
                    # The idempotency reference deliberately uses the public
                    # word resource type; the caller's room scope locates it.
                    self.media.finish(reservation, "word", value["word_id"], status, self.distinct(actions))
                    return value, status
                except Conflict:
                    if attempt or not self.store.get(unique):
                        raise
            raise Conflict("Concurrent shared vocabulary mutation")
        except BaseException:
            self.storage.idempotency.abandon(reservation)
            raise

    @staticmethod
    def distinct(actions):
        """DynamoDB rejects two mutations/checks against the same item."""
        output, seen = [], set()
        for action in actions:
            name, item = next(iter(action.items()))
            key = item.get("Key") or {field: item["Item"][field] for field in ("pk", "sk")}
            identity = (str(key["pk"]), str(key["sk"]))
            if identity not in seen:
                output.append(action)
                seen.add(identity)
        return output
