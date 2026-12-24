import math
from collections.abc import Callable
from functools import wraps
from http import HTTPStatus
from typing import Any

from django.http import HttpRequest, JsonResponse
from django.http.response import HttpResponseBase

from main.account.models import User
from main.core.cache import get_redis_connection

# nginx answers with the same message (reverse-proxy/).
_RATE_LIMIT_EXCEEDED_MESSAGE = "操作太頻繁，請稍後再試。"

_SECONDS_PER_DAY = 24 * 60 * 60

redis = get_redis_connection()
LUA_SCRIPT = redis.register_script("""
local key = KEYS[1]
local rate = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])

local t = redis.call("TIME")
local current_timestamp_ms = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local data = redis.call("HMGET", key, "quota", "timestamp_ms")
local quota = tonumber(data[1]) or capacity
local elapsed_ms = current_timestamp_ms - (tonumber(data[2]) or current_timestamp_ms)

quota = math.min(quota + rate * elapsed_ms / 1000, capacity)
local allowed = 0
if quota >= 1 then
    quota = quota - 1
    allowed = 1
end
redis.call("HSET", key, "quota", quota, "timestamp_ms", current_timestamp_ms)
-- The quota is full again by then, which is the same as having no key.
redis.call("PEXPIRE", key, math.ceil(capacity / rate * 1000))
return allowed
""")


def rate_limit(rate: float, capacity: int | None = None) -> Callable:
    """
    Limits requests with the token bucket algorithm.

    - rate: request per second
    - capacity: "burst size" (the maximum number of requests allowed in a moment)

    On an endpoint that requires login, put it below @require_login. Limits stacked on
    one function each have their own quota. Put the stricter burst limit on top, so the
    requests it rejects do not use up the quota of the limit below it.
    """
    if capacity is None:
        capacity = math.ceil(rate)

    def decorator(func: Callable) -> Callable:
        # Not the URL. See "需要登入的 Endpoint 的 Rate Limit" in
        # docs/specs/architecture.md.
        endpoint = f"{func.__module__}.{func.__qualname__}"

        def make_key(request: HttpRequest) -> str:
            user_id = (
                request.user.id
                if hasattr(request, "user")
                and isinstance(request.user, User)
                and request.user.is_authenticated
                else "anonymous"
            )
            return f"rate_limit:{request.method}:{endpoint}:{rate}:{capacity}:{user_id}"

        @wraps(func)
        def wrap(request: HttpRequest, *args: Any, **kwargs: Any) -> HttpResponseBase:
            allowed = LUA_SCRIPT(keys=[make_key(request)], args=[rate, capacity])
            if bool(int(allowed)):
                return func(request, *args, **kwargs)
            return JsonResponse(
                {"message": _RATE_LIMIT_EXCEEDED_MESSAGE},
                status=HTTPStatus.TOO_MANY_REQUESTS,
            )

        return wrap

    return decorator


# REC-R30
limit_record_writes = rate_limit(rate=1000 / _SECONDS_PER_DAY, capacity=1000)
