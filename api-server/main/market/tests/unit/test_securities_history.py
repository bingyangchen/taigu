from collections.abc import Callable
from datetime import date, datetime, timedelta
from unittest.mock import Mock, patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from requests import ReadTimeout

from main.market import Frequency, Market, ThirdPartyApi
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    Security,
)
from main.market.services.securities_history import (
    correct_securities_history,
    update_securities_history,
)
from main.market.tests.helpers import TWSE_CLOSED_RESPONSE, make_json_response

_TRADING_DATE = date(2023, 12, 1)


@pytest.mark.django_db
class TestUpdateSecuritiesHistory:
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

    @pytest.mark.scenario("MKT-R8.2")
    @patch("django.utils.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_no_close_of_a_security_that_did_not_trade(
        self, _mock_localdate: Mock
    ) -> None:
        Security.objects.create(
            id="6236",
            market=Market.OTC,
            quote_date=_TRADING_DATE,
            quantity=0,
            price=13.0,
            fluct_price=0.0,
        )

        update_securities_history()

        assert not History.objects.exists()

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


def _make_tse_quotes_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "OK",
            "tables": [
                {"fields": ["指數", "收盤指數"], "data": [["加權", "23,000"]]},
                {
                    "fields": ["證券代號", "證券名稱", "成交股數", "收盤價"],
                    "data": rows,
                },
            ],
        }
    )


def _make_otc_quotes_response(rows: list[list[str]]) -> Mock:
    return make_json_response(
        {
            "stat": "ok",
            "tables": [{"fields": ["代號", "名稱", "收盤", "成交股數"], "data": rows}],
        }
    )


_MONDAY = date(2026, 10, 19)
_TUESDAY = date(2026, 10, 20)
_WEDNESDAY = date(2026, 10, 21)

_2330_ON_TSE = ["2330", "台積電", "26,130,506", "1,440.00"]
_6488_ON_OTC = ["6488 ", "環球晶", "376.00", "1,761,566"]


@pytest.mark.django_db
@patch("main.market.services.securities_history.sleep")
@patch("django.utils.timezone.localdate", return_value=_WEDNESDAY)
class TestCorrectSecuritiesHistory:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        Security.objects.create(id="2330", market=Market.TSE)
        Security.objects.create(id="6488", market=Market.OTC)

    @staticmethod
    def _serve(
        responses: dict[tuple[str, date], Mock | Exception],
    ) -> Callable[..., Mock]:
        """Answers as on a closed date for the markets and dates not given."""

        def get(url: str, params: dict, timeout: int) -> Mock:
            is_tse = url == ThirdPartyApi.daily_quotes_by_date[Market.TSE]
            day = datetime.strptime(
                params["date"], "%Y%m%d" if is_tse else "%Y/%m/%d"
            ).date()
            response = responses.get((Market.TSE if is_tse else Market.OTC, day))
            if isinstance(response, Exception):
                raise response
            if response is not None:
                return response
            return (
                make_json_response(TWSE_CLOSED_RESPONSE)
                if is_tse
                else _make_otc_quotes_response([])
            )

        return get

    @staticmethod
    def _store_close(
        security_id: str, day: date, close_price: float, quantity: int = 1000
    ) -> None:
        History.objects.create(
            security_id=security_id,
            frequency=Frequency.DAILY,
            date=day,
            quantity=quantity,
            close_price=close_price,
        )

    @staticmethod
    def _get_closes() -> list[tuple]:
        return sorted(
            History.objects.values_list(
                "security_id", "date", "close_price", "quantity"
            )
        )

    @patch("requests.get")
    def test_makes_the_closes_since_a_date_the_published_ones(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        Security.objects.create(id="6236", market=Market.OTC)
        self._store_close("2330", _MONDAY, 1.0)
        self._store_close("2330", _TUESDAY, 1435.0)
        self._store_close("6236", _TUESDAY, 11.7, quantity=0)
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, _TUESDAY): _make_tse_quotes_response(
                    [_2330_ON_TSE, ["0050", "元大台灣50", "68,386", "62.35"]]
                ),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response(
                    [_6488_ON_OTC, ["6236", "中湛", " ---", "0"]]
                ),
            }
        )

        assert correct_securities_history(_TUESDAY) == []

        assert self._get_closes() == [
            ("2330", _MONDAY, 1.0, 1000),
            ("2330", _TUESDAY, 1440.0, 26130506),
            ("6488", _TUESDAY, 376.0, 1761566),
        ]

    @patch("requests.get")
    def test_takes_a_close_from_the_market_that_published_it(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """A security that moved to the listed market has older closes in TPEx's."""
        Security.objects.create(id="6589", market=Market.TSE)
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, _MONDAY): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, _MONDAY): _make_otc_quotes_response(
                    [["6589", "台康生技", "55.00", "2,000"]]
                ),
                (Market.TSE, _TUESDAY): _make_tse_quotes_response(
                    [["6589", "台康生技", "1,000", "60.00"]]
                ),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response([_6488_ON_OTC]),
            }
        )

        assert correct_securities_history(_MONDAY) == []

        assert [close for close in self._get_closes() if close[0] == "6589"] == [
            ("6589", _MONDAY, 55.0, 2000),
            ("6589", _TUESDAY, 60.0, 1000),
        ]

    @pytest.mark.parametrize(
        "otc_response", [ReadTimeout(), _make_otc_quotes_response([])]
    )
    @patch("requests.get")
    def test_leaves_a_date_as_it_was_when_a_market_is_missing(
        self,
        mock_get: Mock,
        _mock_localdate: Mock,
        _mock_sleep: Mock,
        otc_response: Mock | Exception,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        """
        Without the closes of one market, its securities look as if they had not
        traded, and their stored closes would be deleted.
        """
        self._store_close("2330", _MONDAY, 1435.0)
        self._store_close("6488", _MONDAY, 375.0, quantity=0)
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, _MONDAY): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, _MONDAY): otc_response,
                (Market.TSE, _TUESDAY): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response([_6488_ON_OTC]),
            }
        )

        assert correct_securities_history(_MONDAY) == [_MONDAY]

        assert self._get_closes() == [
            ("2330", _MONDAY, 1435.0, 1000),
            ("2330", _TUESDAY, 1440.0, 26130506),
            ("6488", _MONDAY, 375.0, 0),
            ("6488", _TUESDAY, 376.0, 1761566),
        ]
        # The command lists the dates left at the end.
        assert not [r for r in caplog.records if r.levelname == "ERROR"]

    @patch("requests.get")
    def test_retries_a_date_whose_request_failed(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        serve = self._serve(
            {
                (Market.TSE, _TUESDAY): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response([_6488_ON_OTC]),
            }
        )
        has_failed = False

        def fail_once(url: str, params: dict, timeout: int) -> Mock:
            nonlocal has_failed
            if not has_failed:
                has_failed = True
                raise ReadTimeout
            return serve(url, params, timeout)

        mock_get.side_effect = fail_once

        assert correct_securities_history(_TUESDAY) == []

        assert self._get_closes() == [
            ("2330", _TUESDAY, 1440.0, 26130506),
            ("6488", _TUESDAY, 376.0, 1761566),
        ]

    @patch("requests.get")
    def test_lists_a_date_that_no_market_has_published(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """
        Before the closes are published, a trading day looks like a closed one, and the
        daily cron job may still store a wrong close of it.
        """
        Security.objects.filter(pk="2330").update(
            quote_date=_WEDNESDAY, quantity=1000, price=1435.0, fluct_price=5.0
        )
        self._store_close("2330", _WEDNESDAY, 1435.0)
        mock_get.side_effect = self._serve({})

        assert correct_securities_history(_TUESDAY) == [_WEDNESDAY]

        assert self._get_closes() == [("2330", _WEDNESDAY, 1435.0, 1000)]
        assert Security.objects.get(pk="2330").price == 1435.0

    @patch("requests.get")
    def test_keeps_the_closes_of_a_closed_date(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        self._store_close("2330", _MONDAY, 1435.0, quantity=0)
        mock_get.side_effect = self._serve({})

        assert correct_securities_history(_MONDAY) == []

        assert self._get_closes() == [("2330", _MONDAY, 1435.0, 0)]

    @patch("requests.get")
    def test_corrects_the_price_of_securities_last_quoted_on_the_date(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """
        A delisted security gets no newer quote, so its price would stay wrong. The
        price of a security quoted since then must not go back to an old close.
        """
        for security_id, quote_date in (("2314", _TUESDAY), ("2330", _WEDNESDAY)):
            Security.objects.update_or_create(
                id=security_id,
                defaults={
                    "market": Market.TSE,
                    "quote_date": quote_date,
                    "quantity": 1000,
                    "price": 2.15,
                    "fluct_price": -0.05,
                },
            )
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, _TUESDAY): _make_tse_quotes_response(
                    [["2314", "台揚", "2,106,000", "2.10"], _2330_ON_TSE]
                ),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response([_6488_ON_OTC]),
            }
        )

        correct_securities_history(_TUESDAY)

        assert list(
            Security.objects.filter(pk__in=("2314", "2330"))
            .order_by("pk")
            .values_list("pk", "price", "fluct_price")
        ) == [("2314", 2.1, -0.1), ("2330", 2.15, -0.05)]

    @patch("requests.get")
    def test_does_not_overwrite_a_quote_that_arrives_meanwhile(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """The scheduler keeps writing realtime quotes while the command runs."""
        Security.objects.filter(pk="2330").update(
            quote_date=_TUESDAY, quantity=1000, price=1435.0, fluct_price=5.0
        )
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, _TUESDAY): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, _TUESDAY): _make_otc_quotes_response([_6488_ON_OTC]),
            }
        )
        has_newer_quote_arrived = False

        def write_newer_quote_before_update(
            execute: Callable, sql: str, params: object, many: bool, context: dict
        ) -> object:
            nonlocal has_newer_quote_arrived
            if sql.startswith('UPDATE "security"') and not has_newer_quote_arrived:
                has_newer_quote_arrived = True
                Security.objects.filter(pk="2330").update(
                    quote_date=_WEDNESDAY, price=1450.0, fluct_price=10.0
                )
            return execute(sql, params, many, context)

        with connection.execute_wrapper(write_newer_quote_before_update):
            correct_securities_history(_TUESDAY)

        assert has_newer_quote_arrived
        security = Security.objects.get(pk="2330")
        assert (security.price, security.fluct_price) == (1450.0, 10.0)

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
        """
        A rerun cannot fix a changed format, so the command stops instead of
        logging the same failure for every date.
        """
        mock_get.return_value = make_json_response(payload)

        with pytest.raises(ValueError, match=r"Unexpected response|No table"):
            correct_securities_history(_MONDAY)

    @pytest.mark.parametrize("since", [date(2025, 10, 20), date(2026, 10, 22)])
    @patch("requests.get")
    def test_rejects_a_date_outside_the_retention_period(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock, since: date
    ) -> None:
        """
        The daily cron job would delete older closes the same day, and a mistyped
        date after today would correct nothing and still look like a successful run.
        """
        with pytest.raises(ValueError, match="is not within the retention period"):
            correct_securities_history(since)

        mock_get.assert_not_called()


@patch(
    "main.market.management.commands.correct_securities_history."
    "correct_securities_history",
    return_value=[_MONDAY, _TUESDAY],
)
def test_the_command_fails_when_dates_were_skipped(mock_correct: Mock) -> None:
    with pytest.raises(CommandError, match=r": 2026-10-19, 2026-10-20$"):
        call_command("correct_securities_history", "--since", "2026-10-19")

    mock_correct.assert_called_once_with(_MONDAY)
