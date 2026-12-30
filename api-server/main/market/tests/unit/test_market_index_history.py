from datetime import date, timedelta
from time import time_ns
from unittest.mock import Mock, patch

import pytest
from django.utils import timezone
from requests import ReadTimeout

from main.market import Market
from main.market.models import MarketIndexHistory, MarketIndexPerMinute, Security
from main.market.services.market_index_history import (
    correct_market_indices_history,
    update_market_indices_history,
)
from main.market.tests.helpers import TWSE_CLOSED_RESPONSE, make_json_response


def _make_taiex_month_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "OK",
            "fields": ["日期", "開盤指數", "最高指數", "最低指數", "收盤指數"],
            "data": rows,
        }
    )


def _make_tpex_index_month_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "ok",
            "tables": [
                {
                    "fields": ["日期", "開市", "最高", "最低", "收市", "漲/跌"],
                    "data": rows,
                }
            ],
        }
    )


@pytest.mark.django_db
class TestUpdateMarketIndicesHistory:
    def test_update_market_indices_history(self) -> None:
        """
        Today's closes share one revision taken from the write time, so it keeps
        growing after a database restore and a client that synced up to an earlier
        revision receives them.
        """
        today = timezone.localdate()
        MarketIndexPerMinute.objects.create(
            market=Market.TSE, date=today, number=270, price=15000.0, fluct_price=50.0
        )
        MarketIndexPerMinute.objects.create(
            market=Market.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )
        MarketIndexHistory.objects.create(
            market=Market.TSE,
            date=today - timedelta(days=1),
            close_price=14950.0,
            revision=3,
        )
        microseconds_before_write = time_ns() // 1_000

        update_market_indices_history()

        rows = sorted(
            MarketIndexHistory.objects.filter(date=today).values_list(
                "market", "close_price", "revision"
            )
        )
        [(_, _, otc_revision), (_, _, tse_revision)] = rows
        assert [row[:2] for row in rows] == [(Market.OTC, 220.0), (Market.TSE, 15000.0)]
        assert otc_revision == tse_revision >= microseconds_before_write

    def test_update_market_indices_history_after_the_clock_moves_back(self) -> None:
        """
        A revision above the write time, left by a clock that moved back, still
        gets a larger one, so a client that synced up to it receives the closes.
        """
        today = timezone.localdate()
        MarketIndexPerMinute.objects.create(
            market=Market.TSE, date=today, number=270, price=15000.0, fluct_price=50.0
        )
        MarketIndexPerMinute.objects.create(
            market=Market.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )
        MarketIndexHistory.objects.create(
            market=Market.TSE,
            date=today - timedelta(days=1),
            close_price=14950.0,
            revision=10**17,
        )

        update_market_indices_history()

        assert set(
            MarketIndexHistory.objects.filter(date=today).values_list(
                "revision", flat=True
            )
        ) == {10**17 + 1}

    @pytest.mark.parametrize(
        ("is_open", "market_to_last_number", "markets_without_close"),
        [
            (False, {}, []),
            (True, {Market.TSE: 270, Market.OTC: 270}, []),
            (True, {Market.TSE: 270}, [Market.OTC]),
            (True, {Market.TSE: 200, Market.OTC: 270}, [Market.TSE]),
            (True, {}, [Market.OTC, Market.TSE]),
        ],
    )
    @patch("main.market.services.market_index_history.logger")
    def test_logs_an_error_when_a_closing_index_is_missing(
        self,
        mock_logger: Mock,
        is_open: bool,
        market_to_last_number: dict[str, int],
        markets_without_close: list[str],
    ) -> None:
        today = timezone.localdate()
        Security.objects.create(
            pk="2330",
            market=Market.TSE,
            quote_date=today if is_open else today - timedelta(days=1),
        )
        for market, last_number in market_to_last_number.items():
            for number in (0, last_number):
                MarketIndexPerMinute.objects.create(
                    market=market, date=today, number=number, price=1.0, fluct_price=0.0
                )

        update_market_indices_history()

        assert [call.args[1] for call in mock_logger.error.call_args_list] == (
            [markets_without_close] if markets_without_close else []
        )


@pytest.mark.django_db
@patch("main.market.services.market_index_history.sleep")
@patch("django.utils.timezone.localdate", return_value=date(2026, 12, 10))
class TestCorrectMarketIndicesHistory:
    @patch("requests.get")
    def test_replaces_closes_from_since_date(
        self, mock_get: Mock, _mock_localdate: Mock, mock_sleep: Mock
    ) -> None:
        """
        A closing index taken from a wrong intraday point is replaced, so the
        index history page shows the close TWSE and TPEx publish, while closes
        before the given date, which nobody asked to correct, stay as they were.
        """
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 11, 27), close_price=1.0, revision=1
        )
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 12, 10), close_price=39006.05, revision=1
        )
        month_to_response = {
            "20261101": _make_taiex_month_response(
                [
                    ["115/11/27", "1", "1", "1", "38,000.00"],
                    ["115/11/30", "1", "1", "1", "38,100.50"],
                ]
            ),
            "20261201": _make_taiex_month_response(
                [["115/12/10", "1", "1", "1", "38,880.12"]]
            ),
            "2026/11/01": _make_tpex_index_month_response(
                [["2026/11/30", "1", "1", "1", "300.10", "1"]]
            ),
            "2026/12/01": _make_tpex_index_month_response(
                [["2026/12/10", "1", "1", "1", "310.27", "1"]]
            ),
        }
        mock_get.side_effect = lambda _url, params, timeout: month_to_response[
            params["date"]
        ]

        correct_market_indices_history(date(2026, 11, 30))

        rows = sorted(
            MarketIndexHistory.objects.values_list(
                "market", "date", "close_price", "revision"
            )
        )
        assert [row[:3] for row in rows] == [
            (Market.OTC, date(2026, 11, 30), 300.1),
            (Market.OTC, date(2026, 12, 10), 310.27),
            (Market.TSE, date(2026, 11, 27), 1.0),
            (Market.TSE, date(2026, 11, 30), 38100.5),
            (Market.TSE, date(2026, 12, 10), 38880.12),
        ]
        untouched_revision = rows[2][3]
        [corrected_revision] = {row[3] for row in rows if row[2] != 1.0}
        assert untouched_revision == 1
        assert corrected_revision > 1
        assert mock_sleep.call_count == 4

    @patch("requests.get")
    def test_skips_a_month_twse_has_no_data_for(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """
        Before the first trading day of a month TWSE sends no data instead of an
        empty list, which is not an error.
        """
        month_to_response = {
            "20261201": make_json_response(TWSE_CLOSED_RESPONSE),
            "2026/12/01": _make_tpex_index_month_response([]),
        }
        mock_get.side_effect = lambda _url, params, timeout: month_to_response[
            params["date"]
        ]

        correct_market_indices_history(date(2026, 12, 1))

        assert not MarketIndexHistory.objects.exists()

    def test_rejects_a_date_after_today(
        self, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """
        A mistyped date after today would otherwise correct nothing and still
        look like a successful run.
        """
        with pytest.raises(ValueError, match="is after today"):
            correct_market_indices_history(date(2026, 12, 11))

    @pytest.mark.parametrize(
        ("tpex_response", "expected_error"),
        [
            (ReadTimeout(), ReadTimeout),
            (make_json_response({"stat": "error"}), ValueError),
        ],
    )
    @patch("requests.get")
    def test_writes_nothing_when_a_month_fails(
        self,
        mock_get: Mock,
        _mock_localdate: Mock,
        _mock_sleep: Mock,
        tpex_response: object,
        expected_error: type[Exception],
    ) -> None:
        """
        A failed month stops the command before it writes anything, so the
        stored closes stay consistent and a rerun starts over.
        """
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 12, 10), close_price=39006.05, revision=1
        )

        def get(_url: str, params: dict, timeout: int) -> Mock:
            if "/" in params["date"]:
                if isinstance(tpex_response, Exception):
                    raise tpex_response
                return tpex_response
            return _make_taiex_month_response(
                [["115/12/10", "1", "1", "1", "38,880.12"]]
            )

        mock_get.side_effect = get

        with pytest.raises(expected_error):
            correct_market_indices_history(date(2026, 12, 1))

        assert list(
            MarketIndexHistory.objects.values_list("close_price", flat=True)
        ) == [39006.05]
