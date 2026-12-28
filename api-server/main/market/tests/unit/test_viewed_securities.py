from datetime import date, datetime, timedelta
from uuid import uuid4

import pytest
from redis import Redis

from main.core.tests.clock import freeze_time
from main.market import Market
from main.market.models import Security
from main.market.services import viewed_securities
from main.market.services.viewed_securities import (
    get_viewed_security_ids,
    record_viewed_securities,
)
from main.market.tests.helpers import call_view, taipei_time
from main.market.views import current_stock_info, search

_TEN = taipei_time(date(2023, 12, 1), 10)


def _create_securities(*security_ids: str) -> None:
    Security.objects.bulk_create(
        Security(id=security_id, name=security_id, market=Market.TSE)
        for security_id in security_ids
    )


def _fetch_prices(*security_ids: str) -> dict:
    return call_view(
        current_stock_info,
        "/api/market/current-stock-info",
        {"sids": ",".join(security_ids)},
    )


def test_securities_of_all_users_are_viewed() -> None:
    record_viewed_securities(uuid4(), ["2330", "2317"])
    record_viewed_securities(uuid4(), ["2330", "0050"])

    assert get_viewed_security_ids() == {"2330", "2317", "0050"}


def test_each_user_has_their_own_100_securities() -> None:
    security_ids = [str(number) for number in range(1101, 1221)]
    record_viewed_securities(uuid4(), security_ids[:60])
    record_viewed_securities(uuid4(), security_ids[60:])

    assert get_viewed_security_ids() == set(security_ids)


@pytest.mark.parametrize(
    ("seconds", "expected"), [(90, {"2330"}), (90.001, set[str]())]
)
def test_security_is_viewed_for_90_seconds(
    monkeypatch: pytest.MonkeyPatch, seconds: float, expected: set[str]
) -> None:
    freeze_time(monkeypatch, _TEN)
    record_viewed_securities(uuid4(), ["2330"])

    freeze_time(monkeypatch, _TEN + timedelta(seconds=seconds))

    assert get_viewed_security_ids() == expected


def test_recording_removes_securities_no_longer_viewed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user_id = uuid4()
    freeze_time(monkeypatch, _TEN)
    record_viewed_securities(user_id, ["2330"])

    freeze_time(monkeypatch, _TEN + timedelta(seconds=91))
    record_viewed_securities(user_id, ["2317"])

    key = viewed_securities._REDIS_KEY
    assert viewed_securities._redis.zrange(key, 0, -1) == [f"{user_id}:2317"]
    assert 0 < viewed_securities._redis.ttl(key) <= 90


@pytest.mark.django_db
class TestCurrentStockInfoRecordsViewedSecurities:
    @pytest.mark.scenario("MKT-R26.6")
    def test_a_user_has_the_100_securities_fetched_last(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        holdings = [str(number) for number in range(1101, 1201)]
        _create_securities(*holdings, "2330")

        def fetch_at(moment: datetime, *security_ids: str) -> None:
            freeze_time(monkeypatch, moment)
            _fetch_prices(*security_ids)

        fetch_at(_TEN, *holdings)
        fetch_at(_TEN + timedelta(seconds=5), "2330")

        freeze_time(monkeypatch, _TEN + timedelta(seconds=10))
        viewed = get_viewed_security_ids()
        assert len(viewed) == 100
        assert "2330" in viewed

    def test_records_the_first_100_securities_of_one_request(self) -> None:
        security_ids = [str(number) for number in range(1101, 1202)]
        _create_securities(*security_ids)

        assert len(_fetch_prices(*security_ids)) == 101

        assert get_viewed_security_ids() == set(security_ids[:100])

    def test_leaves_out_unknown_and_delisted_securities(self) -> None:
        _create_securities("2330", "1234")
        Security.objects.filter(pk="1234").update(is_delisted=True)

        _fetch_prices("2330", "1234", "made-up")

        assert get_viewed_security_ids() == {"2330"}

    def test_returns_prices_when_redis_is_down(
        self, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
    ) -> None:
        _create_securities("2330")
        monkeypatch.setattr(viewed_securities, "_redis", Redis(port=1))

        assert _fetch_prices("2330")["2330"]["name"] == "2330"

        assert "Failed to record viewed securities" in caplog.text

    @pytest.mark.scenario("MKT-R26.5")
    def test_search_results_are_not_viewed(self) -> None:
        _create_securities("2330", "2317")

        result = call_view(search, "/api/market/search", {"keyword": "23"})

        assert len(result["data"]) == 2
        assert get_viewed_security_ids() == set()
