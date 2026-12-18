from collections.abc import Callable
from datetime import date, timedelta
from time import time_ns
from unittest.mock import Mock, patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from requests import JSONDecodeError, ReadTimeout

from main.market import Frequency, Market, ThirdPartyApi
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    Security,
)
from main.market.services.market_index_history import update_market_indices_history
from main.market.services.securities_history import (
    backfill_all_securities_history,
    backfill_securities_history,
    update_securities_history,
)
from main.market.tests.helpers import TWSE_CLOSED_RESPONSE, make_json_response

_TRADING_DATE = date(2023, 12, 1)


@pytest.mark.django_db
class TestUpdateAllStocksHistory:
    @pytest.mark.scenario("MKT-R8.1")
    @patch("django.utils.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_closes_and_closing_index_from_last_point(
        self, _mock_localdate: Mock
    ) -> None:
        security = Security.objects.create(
            id="2330",
            market=Market.TSE,
            quote_date=_TRADING_DATE,
            quantity=25_000_000,
            price=1000.0,
            fluct_price=0.0,
        )
        for number, price in ((0, 14900.0), (270, 15000.0)):
            MarketIndexPerMinute.objects.create(
                market=Market.TSE,
                date=_TRADING_DATE,
                number=number,
                price=price,
                fluct_price=0.0,
            )

        update_securities_history()

        assert list(
            History.objects.filter(security=security).values_list(
                "date", "close_price", "quantity"
            )
        ) == [(_TRADING_DATE, 1000.0, 25_000_000)]
        assert list(
            MarketIndexHistory.objects.filter(market=Market.TSE).values_list(
                "date", "close_price"
            )
        ) == [(_TRADING_DATE, 15000.0)]

    def test_update_market_indices_history(self) -> None:
        """Today's closes share one revision taken from the write time, so it keeps
        growing after a database restore and a client that synced up to an earlier
        revision receives them."""
        today = date.today()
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
        """A revision above the write time, left by a clock that moved back, still
        gets a larger one, so a client that synced up to it receives the closes."""
        today = date.today()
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

    @patch("django.utils.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_closes_of_securities_quoted_today_only(
        self, _mock_localdate: Mock
    ) -> None:
        Security.objects.create(
            id="2330",
            market=Market.TSE,
            quote_date=_TRADING_DATE,
            quantity=1000,
            price=1000.0,
            fluct_price=5.0,
        )
        Security.objects.create(
            id="2888",
            market=Market.TSE,
            is_delisted=True,
            quote_date=_TRADING_DATE - timedelta(days=1),
            quantity=1000,
            price=11.8,
            fluct_price=0.1,
        )
        Security.objects.create(id="00993B", market=Market.OTC)

        update_securities_history()

        assert list(History.objects.values_list("security_id", "date")) == [
            ("2330", _TRADING_DATE)
        ]

    @pytest.mark.scenario("MKT-R9.1")
    @patch("django.utils.timezone.localdate", return_value=date(2026, 10, 21))
    def test_deletes_closes_older_than_365_days(self, _mock_localdate: Mock) -> None:
        security = Security.objects.create(id="2330", market=Market.TSE)
        for day in (date(2025, 10, 20), date(2025, 10, 21)):
            History.objects.create(
                security=security,
                frequency=Frequency.DAILY,
                date=day,
                quantity=0,
                close_price=900.0,
            )
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2025, 9, 16), close_price=15000.0, revision=1
        )

        update_securities_history()

        assert list(
            History.objects.filter(security=security).values_list("date", flat=True)
        ) == [date(2025, 10, 21)]
        assert MarketIndexHistory.objects.filter(
            market=Market.TSE, date=date(2025, 9, 16)
        ).exists()


def _make_otc_quotes_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "ok",
            "tables": [{"fields": ["代號", "名稱", "收盤", "成交股數"], "data": rows}],
        }
    )


@pytest.mark.django_db
@patch("main.market.services.securities_history.sleep")
@patch("django.utils.timezone.localdate", return_value=date(2026, 10, 21))
@patch("main.market.services.securities_history._HISTORY_RETENTION", timedelta(days=2))
class TestBackfillAllStocksHistory:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        Security.objects.create(id="2330", market=Market.TSE)
        Security.objects.create(id="2317", market=Market.TSE)
        Security.objects.create(id="6488", market=Market.OTC)

    @patch("requests.get")
    def test_fills_in_missing_closes(
        self, mock_get: Mock, _mock_localdate: Mock, mock_sleep: Mock
    ) -> None:
        """Only the missing closes are fetched, so a rerun is cheap and never
        replaces a close the daily cron job stored."""
        History.objects.create(
            security_id="2330",
            frequency=Frequency.DAILY,
            date=date(2026, 10, 19),
            quantity=1,
            close_price=1.0,
        )
        date_to_response = {
            "20261020": make_json_response(
                {
                    "stat": "OK",
                    "tables": [
                        {"fields": ["指數", "收盤指數"], "data": [["加權", "23,000"]]},
                        {
                            "fields": ["證券代號", "證券名稱", "成交股數", "收盤價"],
                            "data": [
                                ["2330", "台積電", "26,130,506", "1,440.00"],
                                ["2317", "鴻海", "0", "--"],
                                ["0050", "元大台灣50", "68,386", "62.35"],
                            ],
                        },
                    ],
                }
            ),
            "2026/10/19": _make_otc_quotes_response([]),
            "2026/10/20": _make_otc_quotes_response(
                [["6488 ", "環球晶", "376.00", "1,761,566"]]
            ),
        }
        mock_get.side_effect = lambda _url, params, timeout: date_to_response[
            params["date"]
        ]

        assert backfill_all_securities_history() == []

        assert sorted(
            History.objects.values_list(
                "security_id", "date", "quantity", "close_price"
            )
        ) == [
            ("2330", date(2026, 10, 19), 1, 1.0),
            ("2330", date(2026, 10, 20), 26130506, 1440.0),
            ("6488", date(2026, 10, 20), 1761566, 376.0),
        ]
        assert mock_get.call_count == 3
        assert mock_sleep.call_count == 3

    @patch("requests.get")
    def test_treats_a_date_twse_has_no_data_for_as_closed(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = [
            make_json_response(TWSE_CLOSED_RESPONSE),
            _make_otc_quotes_response([]),
        ] * 2

        assert backfill_all_securities_history() == []

        assert not History.objects.exists()

    @patch("requests.get")
    def test_reports_failed_requests_and_keeps_going(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """A rerun fills in what failed, so one failed request must not stop the
        rest of the year from being fetched."""
        not_json = Mock()
        not_json.json.side_effect = JSONDecodeError("Expecting value", "", 0)
        otc_quotes = _make_otc_quotes_response([["6488", "環球晶", "376.00", "1,000"]])
        mock_get.side_effect = [ReadTimeout(), otc_quotes, not_json, otc_quotes]

        assert backfill_all_securities_history() == [
            (Market.TSE, date(2026, 10, 19)),
            (Market.TSE, date(2026, 10, 20)),
        ]

        assert sorted(History.objects.values_list("security_id", "date")) == [
            ("6488", date(2026, 10, 19)),
            ("6488", date(2026, 10, 20)),
        ]

    @pytest.mark.parametrize(
        "payload",
        [
            {"stat": "OK", "tables": [{"fields": ["指數"], "data": [["加權"]]}]},
            {"stat": "查詢日期大於今日，請重新查詢!"},
        ],
    )
    @patch("requests.get")
    def test_stops_at_a_response_in_an_unknown_format(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock, payload: dict
    ) -> None:
        """A rerun cannot fix a changed format, so the backfill stops instead of
        logging the same failure for every date."""
        mock_get.return_value = make_json_response(payload)

        with pytest.raises(ValueError, match="Unexpected response|No table"):
            backfill_all_securities_history()


def _make_tse_quotes_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "OK",
            "tables": [
                {"fields": ["證券代號", "證券名稱", "成交股數", "收盤價"], "data": rows}
            ],
        }
    )


_6589_ON_TSE = ["6589", "台康生技", "1,000", "60.00"]
_6589_ON_OTC = ["6589", "台康生技", "55.00", "2,000"]
_2330_ON_TSE = ["2330", "台積電", "3,000", "1,000.00"]


@pytest.mark.django_db
@patch("main.market.services.securities_history.sleep")
@patch("django.utils.timezone.localdate", return_value=date(2026, 10, 21))
@patch("main.market.services.securities_history._HISTORY_RETENTION", timedelta(days=2))
class TestBackfillSecuritiesHistory:
    """6589 moved from the OTC market to the listed market on 2026-10-20."""

    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        Security.objects.create(id="6589", market=Market.TSE)
        Security.objects.create(id="2330", market=Market.TSE)

    @staticmethod
    def _serve(
        responses: dict[tuple[str, str], Mock | Exception],
    ) -> Callable[..., Mock]:
        def get(url: str, params: dict, timeout: int) -> Mock:
            market = next(
                market
                for market, market_url in ThirdPartyApi.daily_quotes_by_date.items()
                if market_url == url
            )
            response = responses.get((market, params["date"]))
            if isinstance(response, Exception):
                raise response
            if response is not None:
                return response
            if market == Market.TSE:
                return make_json_response(TWSE_CLOSED_RESPONSE)
            return _make_otc_quotes_response([])

        return get

    @patch("requests.get")
    def test_fills_in_each_missing_date_from_the_market_that_quotes_it(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, "20261019"): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, "2026/10/19"): _make_otc_quotes_response([_6589_ON_OTC]),
                (Market.TSE, "20261020"): _make_tse_quotes_response(
                    [_6589_ON_TSE, _2330_ON_TSE]
                ),
            }
        )

        assert backfill_securities_history({"6589"}) == []

        assert sorted(
            History.objects.values_list(
                "security_id", "date", "quantity", "close_price"
            )
        ) == [
            ("6589", date(2026, 10, 19), 2000, 55.0),
            ("6589", date(2026, 10, 20), 1000, 60.0),
        ]
        assert [call.kwargs["params"]["date"] for call in mock_get.call_args_list] == [
            "20261019",
            "2026/10/19",
            "20261020",
        ]

    @patch("requests.get")
    def test_skips_dates_the_security_already_has(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        History.objects.create(
            security_id="6589",
            frequency=Frequency.DAILY,
            date=date(2026, 10, 19),
            quantity=1,
            close_price=1.0,
        )
        mock_get.side_effect = self._serve(
            {(Market.TSE, "20261020"): _make_tse_quotes_response([_6589_ON_TSE])}
        )

        assert backfill_securities_history({"6589"}) == []

        assert sorted(History.objects.values_list("date", "close_price")) == [
            (date(2026, 10, 19), 1.0),
            (date(2026, 10, 20), 60.0),
        ]
        assert [call.kwargs["params"]["date"] for call in mock_get.call_args_list] == [
            "20261020"
        ]

    @patch("requests.get")
    def test_reports_failed_requests_and_keeps_going(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, "20261019"): ReadTimeout(),
                (Market.OTC, "2026/10/19"): _make_otc_quotes_response([_6589_ON_OTC]),
                (Market.TSE, "20261020"): ReadTimeout(),
                (Market.OTC, "2026/10/20"): ReadTimeout(),
            }
        )

        assert backfill_securities_history({"6589"}) == [
            (Market.TSE, date(2026, 10, 19)),
            (Market.TSE, date(2026, 10, 20)),
            (Market.OTC, date(2026, 10, 20)),
        ]

        assert list(History.objects.values_list("security_id", "date")) == [
            ("6589", date(2026, 10, 19))
        ]


@pytest.mark.django_db
class TestBackfillAllStocksHistoryCommand:
    @patch("requests.get")
    def test_rejects_ids_not_in_the_security_table(self, mock_get: Mock) -> None:
        Security.objects.create(id="6589", market=Market.TSE)

        with pytest.raises(CommandError, match=r"Not in the security table: 9999$"):
            call_command("backfill_securities_history", "6589", "9999")

        mock_get.assert_not_called()
