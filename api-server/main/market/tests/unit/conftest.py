import uuid
from collections.abc import Iterator

import pytest

from main.market.services import viewed_stocks


@pytest.fixture(autouse=True)
def viewed_stocks_key(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """
    Keeps the tests away from the stocks that people view in the environment whose Redis
    the tests share.
    """
    key = f"test_viewed_stocks:{uuid.uuid4()}"
    monkeypatch.setattr(viewed_stocks, "_REDIS_KEY", key)
    redis = viewed_stocks._redis
    yield
    redis.delete(key)
