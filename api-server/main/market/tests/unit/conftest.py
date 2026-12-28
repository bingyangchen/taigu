import uuid
from collections.abc import Iterator

import pytest

from main.market.services import viewed_securities


@pytest.fixture(autouse=True)
def viewed_securities_key(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """
    Keeps the tests away from the securities that people view in the environment whose
    Redis the tests share.
    """
    key = f"test_viewed_securities:{uuid.uuid4()}"
    monkeypatch.setattr(viewed_securities, "_REDIS_KEY", key)
    redis = viewed_securities._redis
    yield
    redis.delete(key)
