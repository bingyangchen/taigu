import logging
from collections import Counter
from collections.abc import Iterable, Sequence
from datetime import timedelta
from itertools import islice
from uuid import UUID

from django.utils import timezone
from redis import RedisError

from main.core.cache import get_redis_connection

logger = logging.getLogger(__name__)

_REDIS_KEY = "viewed_securities"
_VIEWED_FOR = timedelta(seconds=90)
_MAX_SECURITIES_PER_USER = 100

_redis = get_redis_connection()


def record_viewed_securities(user_id: UUID, security_ids: Iterable[str]) -> None:
    """
    Pass only the IDs of stocks in the `security` table: any other string a client sends
    would let it fill Redis.
    """
    now = timezone.now()
    member_to_score = {
        f"{user_id}:{security_id}": now.timestamp()
        for security_id in islice(security_ids, _MAX_SECURITIES_PER_USER)
    }
    if not member_to_score:
        return

    try:
        with _redis.pipeline() as pipeline:
            pipeline.zadd(_REDIS_KEY, member_to_score)
            # The key does not expire while anyone keeps fetching prices, and the
            # command that reads the set runs only in trading hours.
            pipeline.zremrangebyscore(
                _REDIS_KEY, "-inf", f"({(now - _VIEWED_FOR).timestamp()}"
            )
            pipeline.expire(_REDIS_KEY, _VIEWED_FOR)
            pipeline.execute()
    except RedisError as e:
        logger.warning("Failed to record viewed stocks: %r", e)


def get_viewed_security_ids() -> set[str]:
    members: Sequence[str] = _redis.zrevrangebyscore(
        _REDIS_KEY, "+inf", (timezone.now() - _VIEWED_FOR).timestamp()
    )
    user_id_to_count = Counter[str]()
    security_ids = set[str]()
    for member in members:
        user_id, security_id = member.split(":", 1)
        if user_id_to_count[user_id] < _MAX_SECURITIES_PER_USER:
            user_id_to_count[user_id] += 1
            security_ids.add(security_id)
    return security_ids
