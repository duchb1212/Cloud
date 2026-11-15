"""Async boundary for blocking repository and dictionary work."""
import asyncio

from .errors import ApiError
from .persistence.errors import Conflict, Forbidden, InvalidRecord, NotFound, StorageUnavailable


async def database_call(function, *args):
    try:
        return await asyncio.to_thread(function, *args)
    except Conflict:
        raise ApiError(409, "VERSION_CONFLICT", "Dữ liệu đã thay đổi. Hãy tải lại rồi thử lại.") from None
    except Forbidden:
        raise ApiError(403, "FORBIDDEN", "Bạn không có quyền truy cập dữ liệu này.") from None
    except NotFound:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy dữ liệu.") from None
    except InvalidRecord:
        raise ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.") from None
    except StorageUnavailable:
        raise ApiError(503, "PROVIDER_UNAVAILABLE", "Chưa kết nối được dịch vụ dữ liệu.", retryable=True) from None
