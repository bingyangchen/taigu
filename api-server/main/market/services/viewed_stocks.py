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

# A sorted set of "<user ID>:<stock ID>", scored by when the frontend last fetched the
# stock's price for the user.
_REDIS_KEY = "viewed_stocks"
_VIEWED_FOR = timedelta(seconds=90)
_MAX_STOCKS_PER_USER = 100

_redis = get_redis_connection()


def record_viewed_stocks(user_id: UUID, stock_ids: Iterable[str]) -> None:
    """
    Pass only the IDs of stocks in the `security` table: any other string a client sends
    would let it fill Redis.
    """
    now = timezone.now()
    member_to_score = {
        f"{user_id}:{stock_id}": now.timestamp()
        for stock_id in islice(stock_ids, _MAX_STOCKS_PER_USER)
    }
    if not member_to_score:
        return

    try:
        with _redis.pipeline() as pipeline:
            pipeline.zadd(_REDIS_KEY, member_to_score)
            # Neither the command that reads the set nor the key's expiry can be left to
            # remove the old members: the command runs only in trading hours, and the
            # key does not expire while anyone keeps fetching prices.
            pipeline.zremrangebyscore(
                _REDIS_KEY, "-inf", f"({(now - _VIEWED_FOR).timestamp()}"
            )
            pipeline.expire(_REDIS_KEY, _VIEWED_FOR)
            pipeline.execute()
    except RedisError as e:
        logger.warning("Failed to record viewed stocks: %r", e)


def get_viewed_stock_ids() -> set[str]:
    members: Sequence[str] = _redis.zrevrangebyscore(
        _REDIS_KEY, "+inf", (timezone.now() - _VIEWED_FOR).timestamp()
    )
    user_id_to_count = Counter[str]()
    stock_ids = set[str]()
    for member in members:
        user_id, stock_id = member.split(":", 1)
        if user_id_to_count[user_id] < _MAX_STOCKS_PER_USER:
            user_id_to_count[user_id] += 1
            stock_ids.add(stock_id)
    return stock_ids
