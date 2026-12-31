import json
import ssl
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from contextlib import AbstractContextManager, contextmanager
from datetime import date, datetime, time, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, HTTPServer
from itertools import count, groupby, pairwise
from pathlib import Path
from threading import Barrier, Lock, Thread, get_ident
from time import sleep
from typing import NamedTuple, Self
from unittest.mock import Mock, patch
from uuid import uuid4

import pytest
import urllib3
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
)
from cryptography.x509.oid import NameOID
from django.db import DatabaseError, connection
from redis import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError
from urllib3.exceptions import (
    ConnectTimeoutError,
    HTTPError,
    ProtocolError,
    ReadTimeoutError,
)

from main.market import Market, ThirdPartyApi
from main.market.models import (
    History,
    MarketIndexPerMinute,
    Security,
    StockPricePerMinute,
)
from main.market.services import viewed_securities
from main.market.services.realtime_quotes import (
    _REALTIME_FETCH_END,
    _REALTIME_REQUEST_INTERVAL_SECONDS,
    RealtimeQuoteFetcher,
    RealtimeResponseError,
    _calculate_minutes_after_opening,
    _calculate_point_numbers,
    _QuoteTime,
    _RealtimeWriteState,
    _SecurityPicker,
    fetch_and_store_realtime_quotes,
)
from main.market.services.securities_history import update_securities_history
from main.market.tests.helpers import (
    TAIPEI,
    fetch_realtime_at,
    make_quote_time,
    make_realtime_quote,
    make_realtime_response,
    parse_realtime_symbols,
    received_at,
    taipei_time,
)

_TRADING_DATE = date(2023, 12, 1)


def _make_realtime_quote(security_id: str, **fields: str) -> dict:
    return make_realtime_quote(security_id, _TRADING_DATE, **fields)


def _received_at(hour: int, minute: int) -> AbstractContextManager[None]:
    return received_at(taipei_time(_TRADING_DATE, hour, minute))


def _fetch_at(
    hour: int,
    minute: int,
    quotes: list[dict],
    second: int = 0,
    fetcher: RealtimeQuoteFetcher | None = None,
) -> None:
    fetch_realtime_at(taipei_time(_TRADING_DATE, hour, minute, second), quotes, fetcher)


def _get_quote(security_id: str) -> tuple:
    return Security.objects.values_list("price", "fluct_price").get(pk=security_id)


def _get_summaries(mock_logger: Mock) -> list[str]:
    return [
        call.args[0] % call.args[1:]
        for call in mock_logger.info.call_args_list
        if call.args[0].startswith("Realtime summary")
    ]


def _get_points(model: type[StockPricePerMinute] | type[MarketIndexPerMinute]) -> list:
    return list(model.objects.order_by("number").values_list("number", "price"))


@pytest.mark.django_db
class TestRealtimeQuoteFetcher:
    @pytest.fixture(autouse=True)
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    def test_knows_the_securities_not_delisted(self) -> None:
        Security.objects.create(id="6488", name="環球晶", market=Market.OTC)
        Security.objects.create(
            id="1234", name="已下市", market=Market.TSE, is_delisted=True
        )

        assert RealtimeQuoteFetcher().security_id_to_symbol == {
            "2330": "tse_2330.tw",
            "6488": "otc_6488.tw",
        }

    @pytest.mark.scenario("MKT-R2.1")
    def test_the_last_traded_price_is_kept_when_the_latest_match_has_no_trade(
        self,
    ) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330",
                    y="100.0",
                    last_traded_price="102.5",
                    a="103.0_103.5",
                    b="101.0_100.5",
                )
            ],
        )

        assert _get_quote("2330") == (102.5, 2.5)
        assert _get_points(StockPricePerMinute) == [(90, 102.5)]

    def test_reads_the_last_traded_price_from_a_trade_sent_as_text(self) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote("2330", y="100.0")
                | {"trade": '{"t":"10:29:18","v":9,"z":"102.5000","ft":20}'}
            ],
        )

        assert _get_quote("2330") == (102.5, 2.5)

    @pytest.mark.parametrize(
        ("bids", "asks", "expected"),
        [
            pytest.param(
                "0.0000_101.5_102.0",
                "0.0000_103.0_103.5",
                (102.0, 2.0),
                marks=pytest.mark.scenario("MKT-R2.2"),
            ),
            pytest.param(
                "-",
                "0.0000_98.0000_98.5000_",
                (98.0, -2.0),
                marks=pytest.mark.scenario("MKT-R2.3"),
            ),
            pytest.param(
                "95.0_94.5",
                "101.0_101.5",
                (100.0, 0.0),
                marks=pytest.mark.scenario("MKT-R2.4"),
            ),
        ],
    )
    def test_an_untraded_security_takes_the_price_the_exchanges_would(
        self, bids: str, asks: str, expected: tuple[float, float]
    ) -> None:
        _fetch_at(
            10,
            30,
            [_make_realtime_quote("2330", y="100.0", a=asks, b=bids, u="110", w="90")],
        )

        assert _get_quote("2330") == expected

    @pytest.mark.scenario("MKT-R2.5")
    def test_no_trade_and_no_yesterday_price_keeps_the_price(self) -> None:
        Security.objects.filter(pk="2330").update(price=98.0, fluct_price=0.0)

        _fetch_at(10, 30, [_make_realtime_quote("2330", v="-", b="99")])

        assert _get_quote("2330") == (98.0, 0.0)
        assert _get_points(StockPricePerMinute) == []

    @pytest.mark.scenario("MKT-R2.6")
    def test_a_volume_without_a_traded_price_is_stored_with_an_estimate(self) -> None:
        Security.objects.filter(pk="2330").update(price=98.0, fluct_price=0.0)

        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330", y="100", v="25000", h="104", l="102", b="101", a="104"
                )
            ],
        )

        assert _get_quote("2330") == (102.0, 2.0)
        assert Security.objects.get(pk="2330").quantity == 25_000_000
        assert _get_points(StockPricePerMinute) == [(90, 102.0)]

    @pytest.mark.parametrize(
        ("high", "low", "expected"),
        [
            pytest.param(
                "105", "101", (102.0, 2.0), marks=pytest.mark.scenario("MKT-R2.7")
            ),
            ("101.5", "101", (101.5, 1.5)),
        ],
    )
    def test_an_estimate_stays_within_the_prices_of_the_day(
        self, high: str, low: str, expected: tuple[float, float]
    ) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330", y="100", v="25000", h=high, l=low, b="102", a="104"
                )
            ],
        )

        assert _get_quote("2330") == expected

    def test_only_the_stored_quote_decides_if_a_traded_price_is_missing(self) -> None:
        fetcher = RealtimeQuoteFetcher()
        untraded = _make_realtime_quote("2330", y="100")
        missing = _make_realtime_quote("2330", y="100", v="1", h="101", l="101")
        traded = _make_realtime_quote("2330", y="100", v="1", z="101")

        _fetch_at(10, 29, [untraded], fetcher=fetcher)
        assert fetcher.get_ids_missing_traded_price() == set()

        _fetch_at(10, 30, [missing], fetcher=fetcher)
        assert fetcher.get_ids_missing_traded_price() == {"2330"}

        _fetch_at(10, 32, [traded], fetcher=fetcher)
        assert fetcher.get_ids_missing_traded_price() == set()

        _fetch_at(10, 31, [missing], fetcher=fetcher)
        assert fetcher.get_ids_missing_traded_price() == set()

    @patch("main.market.services.realtime_quotes.logger")
    def test_a_bad_row_does_not_stop_the_others(self, mock_logger: Mock) -> None:
        _fetch_at(
            10,
            30,
            [
                {"c": "2317", "d": "invalid_date"},
                _make_realtime_quote("2330", y="100", z="101"),
            ],
        )

        assert mock_logger.exception.called
        assert _get_quote("2330") == (101.0, 1.0)

    @pytest.mark.parametrize(
        ("response", "message"),
        [
            (urllib3.HTTPResponse(b"\n\n\n", status=HTTPStatus.OK), "empty body"),
            (urllib3.HTTPResponse(b"<html>", status=HTTPStatus.OK), "<html>"),
            (urllib3.HTTPResponse(b"", status=HTTPStatus.BAD_GATEWAY), "HTTP 502"),
            (
                urllib3.HTTPResponse(
                    json.dumps({"rtcode": "9999", "rtmessage": "參數不足"}).encode(),
                    status=HTTPStatus.OK,
                ),
                "rtcode 9999: 參數不足",
            ),
        ],
    )
    def test_a_response_without_quotes_raises(
        self, response: urllib3.HTTPResponse, message: str
    ) -> None:
        with pytest.raises(RealtimeResponseError, match=message):
            RealtimeQuoteFetcher().store(taipei_time(_TRADING_DATE, 10), response)

    def test_an_earlier_request_answered_later_fills_its_own_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        _fetch_at(
            10,
            4,
            [_make_realtime_quote("t00", y="14950", z="15010")],
            second=40,
            fetcher=fetcher,
        )
        _fetch_at(
            10,
            4,
            [_make_realtime_quote("t00", y="14950", z="15000")],
            second=10,
            fetcher=fetcher,
        )

        assert _get_points(MarketIndexPerMinute) == [(64, 15000.0), (65, 15010.0)]

    @pytest.mark.scenario("MKT-R1.3")
    def test_an_older_quote_from_a_later_request_does_not_overwrite(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for second, price, quoted_at in (
            (3, "601", taipei_time(_TRADING_DATE, 10, 4)),
            (7, "600", taipei_time(_TRADING_DATE, 10, 3, 52)),
        ):
            _fetch_at(
                10,
                4,
                [
                    _make_realtime_quote(
                        "2330", y="100", z=price, tlong=make_quote_time(quoted_at)
                    )
                ],
                second=second,
                fetcher=fetcher,
            )

        assert _get_quote("2330") == (601.0, 501.0)
        assert _get_points(StockPricePerMinute) == [(65, 601.0)]

    @pytest.mark.scenario("MKT-R27.1")
    def test_a_price_reported_late_corrects_the_points_since_its_quote_time(
        self,
    ) -> None:
        fetcher = RealtimeQuoteFetcher()
        quoted_at = make_quote_time(taipei_time(_TRADING_DATE, 10, 3, 10))

        for minute, second, price in ((4, 30, "600"), (6, 20, "598")):
            _fetch_at(
                10,
                minute,
                [
                    _make_realtime_quote(
                        "2330", y="590", last_traded_price=price, tlong=quoted_at
                    )
                ],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [(65, 598.0), (70, 598.0)]

    @pytest.mark.scenario("MKT-R27.2")
    def test_a_quote_fills_the_points_from_its_quote_time_to_its_request(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, price, quoted_at in (
            (0, 10, "600", taipei_time(_TRADING_DATE, 9, 49, 50)),
            (1, 0, "605", taipei_time(_TRADING_DATE, 10)),
        ):
            _fetch_at(
                10,
                minute,
                [
                    _make_realtime_quote(
                        "2330", y="590", z=price, tlong=make_quote_time(quoted_at)
                    )
                ],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [
            (50, 600.0),
            (55, 600.0),
            (60, 605.0),
            (65, 605.0),
        ]

    @pytest.mark.scenario("MKT-R27.3")
    def test_a_quote_newer_than_its_request_makes_only_the_later_point(self) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "t00",
                    y="14950",
                    z="15000",
                    tlong=make_quote_time(taipei_time(_TRADING_DATE, 10, 30, 35)),
                )
            ],
            second=25,
        )

        assert _get_points(MarketIndexPerMinute) == [(91, 15000.0)]

    @pytest.mark.scenario("MKT-R27.4")
    def test_an_older_quote_is_written_only_before_the_newer_one(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, index, quoted_at in (
            (4, 15, "15010", taipei_time(_TRADING_DATE, 10, 4)),
            (4, 40, "15000", taipei_time(_TRADING_DATE, 10, 3, 20)),
        ):
            _fetch_at(
                10,
                minute,
                [
                    _make_realtime_quote(
                        "t00", y="14950", z=index, tlong=make_quote_time(quoted_at)
                    )
                ],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(MarketIndexPerMinute) == [(63, 15000.0), (64, 15010.0)]

    @pytest.mark.scenario("MKT-R5.4")
    def test_index_times_are_rounded_to_the_minute(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, index, quoted_at in (
            (29, 45, "15000", taipei_time(_TRADING_DATE, 10, 28, 50)),
            (30, 15, "15010", taipei_time(_TRADING_DATE, 10, 29, 20)),
            (30, 45, "15020", taipei_time(_TRADING_DATE, 10, 29, 55)),
        ):
            _fetch_at(
                10,
                minute,
                [
                    _make_realtime_quote(
                        "t00", y="14950", z=index, tlong=make_quote_time(quoted_at)
                    )
                ],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(MarketIndexPerMinute) == [
            (89, 15010.0),
            (90, 15020.0),
            (91, 15020.0),
        ]

    @pytest.mark.scenario("MKT-R6.1")
    def test_two_fetches_in_one_five_minutes_make_one_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, price in ((29, "600"), (30, "605")):
            _fetch_at(
                13,
                minute,
                [_make_realtime_quote("2330", y="590", z=price)],
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [(270, 605.0)]

    @pytest.mark.scenario("MKT-R6.3")
    def test_second_half_of_10_05_goes_to_the_next_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, price in ((5, 5, "600"), (5, 35, "601"), (6, 5, "602")):
            _fetch_at(
                10,
                minute,
                [_make_realtime_quote("2330", y="590", z=price)],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [(65, 600.0), (70, 602.0)]

    @pytest.mark.scenario("MKT-R6.4")
    def test_the_09_00_point_is_the_opening_price(self) -> None:
        _fetch_at(9, 2, [_make_realtime_quote("2330", y="590", o="600", z="602")])

        assert list(
            StockPricePerMinute.objects.order_by("number").values_list(
                "number", "price", "fluct_price"
            )
        ) == [(0, 600.0, 10.0), (5, 602.0, 12.0)]

    @pytest.mark.scenario("MKT-R6.5")
    def test_the_opening_price_replaces_the_price_before_the_first_trade(self) -> None:
        Security.objects.create(id="1101", name="台泥", market=Market.TSE)
        fetcher = RealtimeQuoteFetcher()
        before_first_trade = _make_realtime_quote("1101", y="39", b="39.9_39.8")
        after_first_trade = _make_realtime_quote("1101", y="39", o="40.1", z="40.1")

        _fetch_at(9, 2, [before_first_trade], fetcher=fetcher)
        assert _get_points(StockPricePerMinute) == [(0, 39.9), (5, 39.9)]

        _fetch_at(9, 4, [after_first_trade], fetcher=fetcher)
        assert _get_points(StockPricePerMinute) == [(0, 40.1), (5, 40.1)]

    @pytest.mark.scenario("MKT-R6.6")
    def test_the_opening_price_after_09_05_leaves_the_09_00_point(self) -> None:
        Security.objects.create(id="1101", name="台泥", market=Market.TSE)
        fetcher = RealtimeQuoteFetcher()

        _fetch_at(
            9, 2, [_make_realtime_quote("1101", y="39", b="39.8")], fetcher=fetcher
        )
        assert _get_points(StockPricePerMinute) == [(0, 39.8), (5, 39.8)]

        _fetch_at(
            9, 4, [_make_realtime_quote("1101", y="39", b="39.9")], fetcher=fetcher
        )
        assert _get_points(StockPricePerMinute) == [(0, 39.9), (5, 39.9)]

        _fetch_at(
            9,
            21,
            [_make_realtime_quote("1101", y="39", o="40.1", z="40.1")],
            fetcher=fetcher,
        )
        assert _get_points(StockPricePerMinute) == [(0, 39.9), (5, 39.9), (25, 40.1)]

    def test_a_late_fetch_of_an_early_quote_keeps_the_opening_price(self) -> None:
        _fetch_at(
            9,
            8,
            [
                _make_realtime_quote(
                    "2330",
                    y="590",
                    o="600",
                    z="602",
                    tlong=make_quote_time(taipei_time(_TRADING_DATE, 9, 3)),
                )
            ],
        )

        assert _get_points(StockPricePerMinute) == [(0, 600.0), (5, 602.0), (10, 602.0)]

    @pytest.mark.scenario("MKT-R6.7")
    def test_a_quote_from_before_09_00_fills_the_points_since_09_00(self) -> None:
        Security.objects.create(id="1101", name="台泥", market=Market.TSE)

        _fetch_at(
            9,
            6,
            [
                _make_realtime_quote(
                    "1101",
                    y="39",
                    b="39.9",
                    tlong=make_quote_time(taipei_time(_TRADING_DATE, 8, 50)),
                )
            ],
        )

        assert _get_points(StockPricePerMinute) == [(0, 39.9), (5, 39.9), (10, 39.9)]

    @pytest.mark.parametrize(
        ("minute", "second", "expected"),
        [
            (0, 10, [(0, 600.0)]),
            (5, 29, [(0, 600.0), (5, 602.0)]),
            (5, 30, [(10, 602.0)]),
        ],
    )
    def test_the_opening_price_is_taken_until_09_05(
        self, minute: int, second: int, expected: list[tuple]
    ) -> None:
        _fetch_at(
            9,
            minute,
            [_make_realtime_quote("2330", y="590", o="600", z="602")],
            second=second,
        )

        assert _get_points(StockPricePerMinute) == expected

    @pytest.mark.scenario("MKT-R7.1")
    def test_the_first_points_of_a_day_replace_those_of_the_day_before(self) -> None:
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        previous = {"date": date(2023, 11, 30), "number": 270, "fluct_price": 1.0}
        for security_id in ("2330", "2317"):
            StockPricePerMinute.objects.create(
                security_id=security_id, price=590.0, **previous
            )
        for market in (Market.TSE, Market.OTC):
            MarketIndexPerMinute.objects.create(market=market, price=150.0, **previous)

        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote("2330", y="590", z="600"),
                _make_realtime_quote("t00", y="14950", z="15000"),
            ],
        )

        assert list(
            StockPricePerMinute.objects.order_by("security").values_list(
                "security", "date", "number", "price"
            )
        ) == [
            ("2317", date(2023, 11, 30), 270, 590.0),
            ("2330", _TRADING_DATE, 90, 600.0),
        ]
        assert list(
            MarketIndexPerMinute.objects.order_by("market").values_list(
                "market", "date", "number", "price"
            )
        ) == [
            (Market.OTC, date(2023, 11, 30), 270, 150.0),
            (Market.TSE, _TRADING_DATE, 90, 15000.0),
        ]

    @patch("main.market.services.realtime_quotes.IntradayPricesCacheManager")
    def test_deletes_the_cache_of_the_points_it_stores(self, mock_cache: Mock) -> None:
        moment = taipei_time(_TRADING_DATE, 10, 30)

        RealtimeQuoteFetcher().store(
            moment,
            make_realtime_response(
                [
                    _make_realtime_quote("2330", y="590", z="600"),
                    _make_realtime_quote("t00", y="14950", z="15000"),
                    _make_realtime_quote("o00", y="150"),
                ],
                moment,
            ),
        )

        [call] = mock_cache.delete_many.call_args_list
        assert sorted(call.args[0]) == ["2330", Market.TSE]


@pytest.mark.django_db
class TestRealtimeQuoteFetcherRequest:
    def test_a_request_for_no_security_carries_the_indexes(self) -> None:
        with patch("urllib3.PoolManager.request") as request:
            RealtimeQuoteFetcher().request([])

        [call] = request.call_args_list
        assert parse_realtime_symbols(call.args[1]) == ["tse_t00.tw", "otc_o00.tw"]

    def test_a_cut_connection_is_not_retried(
        self, realtime_server: "_RealtimeServer"
    ) -> None:
        realtime_server.reply = None

        with pytest.raises(HTTPError):
            RealtimeQuoteFetcher().request([])

        assert realtime_server.request_count == 1

    def test_a_redirect_is_not_followed(
        self, realtime_server: "_RealtimeServer"
    ) -> None:
        realtime_server.reply = (HTTPStatus.FOUND, {"Location": "/elsewhere"})

        assert RealtimeQuoteFetcher().request([]).status == HTTPStatus.FOUND

        assert realtime_server.request_count == 1

    def test_an_untrusted_certificate_is_refused(self, tmp_path: Path) -> None:
        certificate, _ca_certificate = _make_certificate(tmp_path, "localhost")
        server = _RealtimeServer()

        with (
            server.run(certificate),
            pytest.raises(urllib3.exceptions.SSLError, match="CERTIFICATE_VERIFY"),
        ):
            RealtimeQuoteFetcher().request([])

        assert server.request_count == 0

    def test_a_certificate_of_another_host_is_refused(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        certificate, ca_certificate = _make_certificate(tmp_path, "example.com")
        monkeypatch.setenv("SSL_CERT_FILE", str(ca_certificate))

        with (
            _RealtimeServer().run(certificate),
            pytest.raises(urllib3.exceptions.SSLError, match="Hostname mismatch"),
        ):
            RealtimeQuoteFetcher().request([])

    def test_a_certificate_without_a_key_identifier_is_accepted(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        certificate, ca_certificate = _make_certificate(tmp_path, "localhost")
        monkeypatch.setenv("SSL_CERT_FILE", str(ca_certificate))
        server = _RealtimeServer()
        server.reply = (HTTPStatus.OK, {})

        with server.run(certificate):
            assert RealtimeQuoteFetcher().request([]).status == HTTPStatus.OK


class _RealtimeServer:
    def __init__(self) -> None:
        self.reply: tuple[HTTPStatus, dict[str, str]] | None = None
        self.request_count = 0

    @contextmanager
    def run(self, certificate: Path | None = None) -> Iterator[None]:
        realtime_server = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                realtime_server.request_count += 1
                self.close_connection = True
                if realtime_server.reply is None:
                    return

                status, headers = realtime_server.reply
                self.send_response(status)
                for name, value in (headers | {"Content-Length": "0"}).items():
                    self.send_header(name, value)
                self.end_headers()

            def log_message(self, *_args: object) -> None:
                pass

        with HTTPServer(("127.0.0.1", 0), Handler) as server:
            # The client hangs up in the TLS handshake, which is not worth a traceback.
            server.handle_error = lambda *_args: None  # type: ignore[method-assign]
            scheme = "http"
            if certificate is not None:
                scheme = "https"
                context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                context.load_cert_chain(certificate)
                server.socket = context.wrap_socket(server.socket, server_side=True)
            thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
            thread.start()
            url = f"{scheme}://localhost:{server.server_port}/?ex_ch="
            try:
                with patch.dict(ThirdPartyApi.realtime, stock=url):
                    yield
            finally:
                server.shutdown()
                thread.join()


@pytest.fixture
def realtime_server() -> Iterator[_RealtimeServer]:
    server = _RealtimeServer()
    with server.run():
        yield server


def _make_certificate(directory: Path, host: str) -> tuple[Path, Path]:
    now = datetime.now(TAIPEI)
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test CA")])
    key = ec.generate_private_key(ec.SECP256R1())

    def sign(
        name: x509.Name,
        public_key: ec.EllipticCurvePublicKey,
        extension: x509.ExtensionType,
    ) -> bytes:
        return (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(ca_name)
            .public_key(public_key)
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=1))
            .add_extension(extension, critical=True)
            .sign(ca_key, hashes.SHA256())
            .public_bytes(Encoding.PEM)
        )

    ca_path = directory / "ca.pem"
    # Has no Subject Key Identifier, like one of TWSE's CA certificates.
    ca_path.write_bytes(
        sign(
            ca_name,
            ca_key.public_key(),
            x509.BasicConstraints(ca=True, path_length=None),
        )
    )
    path = directory / "server.pem"
    path.write_bytes(
        key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption())
        + sign(
            x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, host)]),
            key.public_key(),
            x509.SubjectAlternativeName([x509.DNSName(host)]),
        )
    )
    return path, ca_path


class _FakeClock:
    def __init__(self, start: datetime) -> None:
        self.now = start
        self._lock = Lock()

    def localtime(self, *_args: object) -> datetime:
        with self._lock:
            return self.now

    def monotonic(self) -> float:
        with self._lock:
            return self.now.timestamp()

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self.now += timedelta(seconds=seconds)


class _InlineExecutor:
    """
    Runs each request at once in the caller's thread, so a request is sent before
    the fake clock moves on.
    """

    def __init__(self, **_kwargs: object) -> None:
        pass

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_args: object) -> None:
        pass

    def submit(self, fn: Callable[..., None], *args: object) -> None:
        fn(*args)


class _SentRequest(NamedTuple):
    sent_at: datetime
    ids: set[str]


type _Reply = Callable[[_SentRequest], urllib3.HTTPResponse]


def _reply_without_quotes(request: _SentRequest) -> urllib3.HTTPResponse:
    return make_realtime_response([], request.sent_at)


def _run_realtime_command(
    start: datetime,
    end: datetime | None = None,
    reply: _Reply = _reply_without_quotes,
    viewed: Sequence[str] = (),
    cache_error: Exception | None = None,
) -> list[_SentRequest]:
    clock = _FakeClock(start)
    sent: list[_SentRequest] = []

    def answer(_method: str, url: str, **_kwargs: object) -> urllib3.HTTPResponse:
        request = _SentRequest(
            clock.now,
            {
                symbol.removesuffix(".tw").split("_")[1]
                for symbol in parse_realtime_symbols(url)
            },
        )
        sent.append(request)
        return reply(request)

    module = "main.market.services.realtime_quotes"
    with (
        patch("django.utils.timezone.localtime", clock.localtime),
        patch("django.utils.timezone.now", clock.localtime),
        patch(f"{module}.monotonic", clock.monotonic),
        patch(f"{module}.sleep", clock.sleep),
        patch(f"{module}.ThreadPoolExecutor", _InlineExecutor),
        patch(
            f"{module}._REALTIME_FETCH_END", end.time() if end else _REALTIME_FETCH_END
        ),
        patch("urllib3.PoolManager.request", side_effect=answer),
        patch(
            f"{module}.IntradayPricesCacheManager.delete_many", side_effect=cache_error
        ),
    ):
        viewed_securities.record_viewed_securities(uuid4(), viewed)
        fetch_and_store_realtime_quotes()
    return sent


@pytest.mark.django_db(transaction=True)
class TestFetchAndStoreRealtimeQuotes:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        for security_id in ("2330", "2317", "2454"):
            Security.objects.create(id=security_id, name=security_id, market="tse")

    @pytest.mark.scenario("MKT-R1.1")
    def test_fetches_until_14_00_and_ends(self) -> None:
        close = taipei_time(_TRADING_DATE, 14)

        sent = _run_realtime_command(taipei_time(_TRADING_DATE, 13, 59))

        assert all(request.sent_at < close for request in sent)
        assert sent[-1].sent_at >= close - timedelta(
            seconds=_REALTIME_REQUEST_INTERVAL_SECONDS
        )
        gaps = [
            (later.sent_at - earlier.sent_at).total_seconds()
            for earlier, later in pairwise(sent)
        ]
        assert gaps == pytest.approx([_REALTIME_REQUEST_INTERVAL_SECONDS] * len(gaps))

    @pytest.mark.scenario("MKT-R1.4")
    def test_index_point_comes_from_the_only_request_that_succeeds(self) -> None:
        requests = count()

        def succeed_once(request: _SentRequest) -> urllib3.HTTPResponse:
            if next(requests) != 1:
                raise ProtocolError("Connection aborted.")
            return make_realtime_response(
                [_make_realtime_quote("t00", y="22900", z="23000")], request.sent_at
            )

        _run_realtime_command(
            taipei_time(_TRADING_DATE, 10, 29, 30),
            taipei_time(_TRADING_DATE, 10, 30, 30),
            succeed_once,
        )

        assert _get_points(MarketIndexPerMinute) == [(90, 23000.0)]

    @pytest.mark.parametrize(
        "error",
        [
            ConnectTimeoutError("timed out"),
            ReadTimeoutError(Mock(), "/", "Read timed out."),
            ProtocolError("Connection aborted."),
            RealtimeResponseError("empty body"),
        ],
    )
    @patch("main.market.services.realtime_quotes.logger")
    def test_a_failed_request_logs_one_line_and_the_next_is_sent(
        self, mock_logger: Mock, error: Exception
    ) -> None:
        errors = iter([error])

        def fail_first(request: _SentRequest) -> urllib3.HTTPResponse:
            for first_error in errors:
                raise first_error
            return _reply_without_quotes(request)

        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 13, 59, 50),
            taipei_time(_TRADING_DATE, 14),
            fail_first,
        )

        assert len(sent) == 5
        mock_logger.warning.assert_called_once()
        mock_logger.exception.assert_not_called()

    @patch("main.market.services.realtime_quotes.logger")
    def test_a_failure_to_store_logs_the_traceback(self, mock_logger: Mock) -> None:
        def reply(request: _SentRequest) -> urllib3.HTTPResponse:
            return make_realtime_response(
                [_make_realtime_quote("2330", z="600")], request.sent_at
            )

        with patch(
            "main.market.services.realtime_quotes._store_security_points",
            side_effect=DatabaseError,
        ):
            sent = _run_realtime_command(
                taipei_time(_TRADING_DATE, 13, 59, 58),
                taipei_time(_TRADING_DATE, 14),
                reply,
            )

        assert len(sent) == 1
        mock_logger.exception.assert_called_once()

    @patch("main.market.services.realtime_quotes.logger")
    def test_logs_a_summary_each_minute(self, mock_logger: Mock) -> None:
        def fail_2317(request: _SentRequest) -> urllib3.HTTPResponse:
            if "2317" in request.ids:
                raise ProtocolError("Connection aborted.")
            return _reply_without_quotes(request)

        with patch(
            "main.market.services.realtime_quotes._REALTIME_SECURITIES_PER_REQUEST", 1
        ):
            _run_realtime_command(
                taipei_time(_TRADING_DATE, 10),
                taipei_time(_TRADING_DATE, 10, 7),
                fail_2317,
                viewed=["2330", "2317"],
            )

        summaries = _get_summaries(mock_logger)
        assert len(summaries) == 7
        assert summaries[0].startswith("Realtime summary: 30 requests sent, ")
        assert "; 1 of 2 viewed securities fetched in the last 30 s;" in summaries[0]
        assert "; 0 securities with an estimated price;" in summaries[0]
        assert summaries[0].endswith("; 0 of 3 securities not fetched for over 300 s.")
        # Nobody has fetched a price for more than 90 seconds.
        assert "; 0 of 0 viewed securities fetched in the last 30 s;" in summaries[-1]
        assert summaries[-1].endswith("; 1 of 3 securities not fetched for over 300 s.")

    @pytest.mark.parametrize(("last_price", "error_count"), [("-", 1), ("600", 0)])
    @patch("main.market.services.realtime_quotes.logger")
    def test_logs_an_error_when_a_traded_price_is_still_missing_at_the_end(
        self, mock_logger: Mock, last_price: str, error_count: int
    ) -> None:
        """
        If TWSE renames the field of the last traded price, nobody would otherwise
        notice that every close is an estimate.
        """
        prices = iter(["-", last_price])

        def reply(request: _SentRequest) -> urllib3.HTTPResponse:
            return make_realtime_response(
                [
                    _make_realtime_quote(
                        "2330", y="590", v="1", h="600", l="600", z=next(prices)
                    )
                ],
                request.sent_at,
            )

        _run_realtime_command(
            taipei_time(_TRADING_DATE, 13, 59, 56),
            taipei_time(_TRADING_DATE, 14),
            reply,
        )

        [summary] = _get_summaries(mock_logger)
        assert f"; {error_count} securities with an estimated price;" in summary
        assert mock_logger.error.call_count == error_count

    @pytest.mark.parametrize(
        ("working_until", "error_count"),
        [(taipei_time(_TRADING_DATE, 10, 5), 2), (None, 0)],
        ids=["outage", "no-outage"],
    )
    @patch("main.market.services.realtime_quotes.logger")
    def test_logs_an_error_when_no_request_succeeds_for_ten_minutes(
        self, mock_logger: Mock, working_until: datetime | None, error_count: int
    ) -> None:
        def reply(request: _SentRequest) -> urllib3.HTTPResponse:
            if working_until and request.sent_at >= working_until:
                raise ProtocolError("Connection aborted.")
            return _reply_without_quotes(request)

        _run_realtime_command(
            taipei_time(_TRADING_DATE, 10), taipei_time(_TRADING_DATE, 10, 16), reply
        )

        outage_errors = [
            call
            for call in mock_logger.error.call_args_list
            if "No realtime request has succeeded" in call.args[0]
        ]
        assert len(outage_errors) == error_count

    @pytest.mark.parametrize(
        ("failing_from", "error_count"),
        [
            (taipei_time(_TRADING_DATE, 13, 34), 1),
            (taipei_time(_TRADING_DATE, 13, 36), 0),
        ],
    )
    @patch("main.market.services.realtime_quotes.logger")
    def test_logs_an_error_when_quotes_stop_before_the_closes_are_published(
        self, mock_logger: Mock, failing_from: datetime, error_count: int
    ) -> None:
        def reply(request: _SentRequest) -> urllib3.HTTPResponse:
            if request.sent_at >= failing_from:
                raise ProtocolError("Connection aborted.")
            return _reply_without_quotes(request)

        _run_realtime_command(taipei_time(_TRADING_DATE, 13, 30), reply=reply)

        assert [
            call.args[1:]
            for call in mock_logger.error.call_args_list
            if "were not fetched after their closes" in call.args[0]
        ] == [(3, 3)] * error_count

    def test_leaves_no_database_connection_open(self) -> None:
        """Each of its threads would otherwise hold one for the whole day."""
        _run_realtime_command(
            taipei_time(_TRADING_DATE, 10), taipei_time(_TRADING_DATE, 10, 0, 1)
        )

        assert connection.connection is None

    def test_a_viewed_security_it_does_not_fetch_is_left_out(self) -> None:
        """
        A security listed or delisted after the command started, for one. The other
        viewed securities would otherwise not be fetched either.
        """
        [first, *_] = _run_realtime_command(
            taipei_time(_TRADING_DATE, 10),
            taipei_time(_TRADING_DATE, 10, 0, 3),
            viewed=["2330", "7777"],
        )

        assert first.ids == {"t00", "o00", "2330"}


@pytest.mark.django_db(transaction=True)
class TestPickSecurities:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        security_ids = [str(number) for number in range(1001, 3000)]
        Security.objects.bulk_create(
            Security(id=security_id, name=security_id, market=Market.TSE)
            for security_id in ("6251", *security_ids)
        )

    @pytest.mark.scenario("MKT-R26.1")
    def test_every_other_request_fetches_only_viewed_securities(self) -> None:
        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 10),
            taipei_time(_TRADING_DATE, 10, 1),
            viewed=["2330"],
        )

        assert len(sent) == 30
        assert all(request.ids == {"t00", "o00", "2330"} for request in sent[::2])
        others = [request.ids - {"t00", "o00"} for request in sent[1::2]]
        assert [len(ids) for ids in others] == [50] * 15
        assert len(set[str]().union(*others)) == 750

    @pytest.mark.scenario("MKT-R26.2")
    def test_a_security_is_not_viewed_after_90_seconds(self) -> None:
        start = taipei_time(_TRADING_DATE, 10)

        sent = _run_realtime_command(
            start, taipei_time(_TRADING_DATE, 10, 3), viewed=["2330"]
        )

        only_viewed = [
            request.sent_at for request in sent if request.ids == {"t00", "o00", "2330"}
        ]
        assert only_viewed[-1] == start + timedelta(seconds=88)

    @pytest.mark.scenario("MKT-R26.3")
    def test_a_failed_request_is_not_sent_again_for_30_seconds(self) -> None:
        times_requested = count(1)
        failed_at: list[datetime] = []

        def fail_the_second_time(request: _SentRequest) -> urllib3.HTTPResponse:
            if "2330" in request.ids and next(times_requested) == 2:
                failed_at.append(request.sent_at)
                raise ProtocolError("Connection aborted.")
            return _reply_without_quotes(request)

        # The 2,000 securities take 40 requests, 80 seconds.
        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 9, 58),
            taipei_time(_TRADING_DATE, 10, 3),
            fail_the_second_time,
        )

        next_sent_at = min(
            request.sent_at
            for request in sent
            if request.sent_at > failed_at[0] and "2330" in request.ids
        )
        assert next_sent_at == failed_at[0] + timedelta(seconds=30)

    @pytest.mark.scenario("MKT-R26.4")
    def test_fetches_all_securities_when_redis_is_down(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(viewed_securities, "_redis", Redis(port=1))

        def reply(request: _SentRequest) -> urllib3.HTTPResponse:
            return make_realtime_response(
                [
                    _make_realtime_quote(security_id, y="100", z="101")
                    for security_id in request.ids
                ],
                request.sent_at,
            )

        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 10),
            taipei_time(_TRADING_DATE, 10, 1),
            reply,
            viewed=["2330"],
            cache_error=RedisConnectionError("Connection refused."),
        )

        requested = [request.ids - {"t00", "o00"} for request in sent]
        assert [len(ids) for ids in requested] == [50] * 30
        fetched = set[str]().union(*requested)
        # No security is fetched twice, so the requests count as successes though the
        # cache cannot be deleted.
        assert len(fetched) == 1500
        assert (
            set(Security.objects.filter(price=101.0).values_list("pk", flat=True))
            == fetched
        )

    def test_reads_redis_once_a_minute_while_it_is_down(self) -> None:
        with patch(
            "main.market.services.realtime_quotes.get_viewed_security_ids",
            side_effect=RedisTimeoutError,
        ) as read:
            _run_realtime_command(
                taipei_time(_TRADING_DATE, 10), taipei_time(_TRADING_DATE, 10, 3)
            )

        # Once at each of the three minutes, and before the summary at the end.
        assert read.call_count == 4

    @pytest.mark.scenario("MKT-R26.7")
    def test_a_security_twse_leaves_out_waits_for_the_others(self) -> None:
        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 10), taipei_time(_TRADING_DATE, 10, 3)
        )

        first, second = [
            index for index, request in enumerate(sent) if "6251" in request.ids
        ][:2]
        between = set[str]().union(
            *(request.ids for request in sent[first + 1 : second + 1])
        )
        assert first == 0
        assert len((sent[first].ids | between) - {"t00", "o00"}) == 2000

    def test_more_than_50_viewed_securities_take_turns(self) -> None:
        # The last ones, which the requests for all securities do not reach.
        viewed = [str(number) for number in range(2900, 3000)]

        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 10),
            taipei_time(_TRADING_DATE, 10, 0, 16),
            viewed=viewed,
        )

        first, second, third, fourth = (
            request.ids - {"t00", "o00"} for request in sent[::2]
        )
        assert first | second == set(viewed)
        assert (third, fourth) == (first, second)


def test_a_late_reply_does_not_make_a_security_look_fetched_earlier() -> None:
    start = taipei_time(_TRADING_DATE, 10)
    security_picker = _SecurityPicker(["2330"], start)
    security_picker.mark_fetched(["2330"], start + timedelta(seconds=40))
    security_picker.mark_fetched(["2330"], start)

    assert security_picker.count_fresh(["2330"], start + timedelta(seconds=60)) == 1


def test_an_older_quote_waits_until_the_newer_one_is_written() -> None:
    newer_at = taipei_time(_TRADING_DATE, 10, 4)
    older_at = newer_at - timedelta(seconds=5)
    write_state = _RealtimeWriteState()
    written: list[Security] = []
    older = Thread(
        target=write_state.write_newer,
        args=(
            [(Security(id="2330", price=600.0), _QuoteTime(older_at, older_at))],
            [],
            [],
            set(),
        ),
    )

    def write(quotes: list[Security]) -> None:
        if quotes[0].price == 601.0:
            older.start()
            older.join(timeout=0.2)
        written.extend(quotes)

    with patch("main.market.services.realtime_quotes._store_quotes", write):
        write_state.write_newer(
            [(Security(id="2330", price=601.0), _QuoteTime(newer_at, newer_at))],
            [],
            [],
            set(),
        )
        older.join()

    assert [quote.price for quote in written] == [601.0]


def test_a_response_waits_until_the_one_before_it_is_written() -> None:
    write_state = _RealtimeWriteState()
    responses = 20
    all_started = Barrier(responses)
    writers: list[int] = []

    def write(_records: list) -> None:
        sleep(0.001)
        writers.append(get_ident())

    def write_response(number: int) -> None:
        quoted_at = taipei_time(_TRADING_DATE, 10)
        quote_time = _QuoteTime(quoted_at, quoted_at)
        security_id = str(number)
        all_started.wait()
        write_state.write_newer(
            [(Security(id=security_id), quote_time)],
            [(StockPricePerMinute(security_id=security_id, number=1), quote_time)],
            [],
            set(),
        )

    module = "main.market.services.realtime_quotes"
    with (
        patch(f"{module}._store_quotes", write),
        patch(f"{module}._store_security_points", write),
        ThreadPoolExecutor(responses) as executor,
    ):
        list(executor.map(write_response, range(responses)))

    assert [len(list(writes)) for _, writes in groupby(writers)] == [2] * responses


@pytest.mark.django_db
class TestRealtimeQuoteFetcherStore:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    @pytest.mark.scenario("MKT-R3.1")
    def test_quantity_is_lots_times_1000(self, security: Security) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", v="25000", y="100", z="102.5")])

        assert Security.objects.get(pk=security.pk).quantity == 25_000_000

    @pytest.mark.scenario("MKT-R4.1")
    def test_closed_day_keeps_price_and_writes_no_close(
        self, security: Security
    ) -> None:
        Security.objects.filter(pk=security.pk).update(
            quote_date=_TRADING_DATE - timedelta(days=1),
            quantity=0,
            price=102.5,
            fluct_price=2.5,
        )
        quote = _make_realtime_quote("2330", d="20231130", y="100", z="105")

        _fetch_at(10, 0, [quote])
        with _received_at(15, 0):
            update_securities_history()

        assert Security.objects.get(pk=security.pk).price == 102.5
        assert not StockPricePerMinute.objects.exists()
        assert not History.objects.filter(date=_TRADING_DATE).exists()

    @pytest.mark.scenario("MKT-R5.1")
    def test_index_fetched_at_minute_adds_point(self) -> None:
        _fetch_at(
            10, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")], second=10
        )

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(90, 15000.0)]

    @pytest.mark.scenario("MKT-R5.2")
    def test_index_fetched_after_close_updates_closing_point(self) -> None:
        """
        Each fetch after 13:30 updates the 13:30 point, so the point holds the
        close once any fetch after TWSE publishes it succeeds.
        """
        _fetch_at(13, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")])
        _fetch_at(13, 45, [_make_realtime_quote("t00", z="15020.0", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R5.3")
    def test_index_without_value_keeps_closing_point(self) -> None:
        """
        A fetch without the index must not overwrite the close with yesterday's
        index, which the fallback that MKT-R2 has for securities would pick.
        """
        _fetch_at(13, 45, [_make_realtime_quote("t00", z="15020.0", y="14950.0")])

        _fetch_at(13, 59, [_make_realtime_quote("t00", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R6.2")
    def test_security_price_fetched_after_close_updates_closing_point(
        self, security: Security
    ) -> None:
        """
        A failed fetch after 13:30 must not leave the 13:30 point at a price from
        before the close, so every later fetch updates it.
        """
        StockPricePerMinute.objects.create(
            security=security,
            date=_TRADING_DATE,
            number=270,
            price=1000.0,
            fluct_price=0.0,
        )
        points = StockPricePerMinute.objects.filter(security=security).values_list(
            "number", "price"
        )

        _fetch_at(13, 45, [_make_realtime_quote("2330", z="1003.0", y="1000.0")])

        assert list(points.all()) == [(270, 1003.0)]

        _fetch_at(13, 59, [_make_realtime_quote("2330", z="1005.0", y="1000.0")])

        assert list(points.all()) == [(270, 1005.0)]


class TestCalculateMinutesAfterOpening:
    @pytest.mark.parametrize(
        ("time_of_day", "expected"),
        [
            (time(8, 30), 0),
            (time(8, 59, 29), 0),
            (time(9, 0), 0),
            (time(10, 30, 29, 999999), 90),
            (time(10, 30, 30), 91),
            (time(13, 29, 29), 269),
            (time(13, 29, 30), 270),
            (time(13, 45), 270),
            (time(13, 59, 59), 270),
        ],
    )
    def test_rounds_to_the_nearest_minute(
        self, time_of_day: time, expected: int
    ) -> None:
        moment = datetime.combine(_TRADING_DATE, time_of_day, tzinfo=TAIPEI)

        assert _calculate_minutes_after_opening(moment) == expected


class TestCalculatePointNumbers:
    @pytest.mark.parametrize(
        ("time_of_day", "expected"),
        [
            (time(9, 0), 0),
            (time(9, 0, 30), 5),
            (time(9, 3), 5),
            (time(10, 5, 29), 65),
            (time(10, 5, 30), 70),
            (time(13, 25), 265),
            (time(13, 29), 270),
            (time(13, 30), 270),
            (time(13, 59, 59), 270),
        ],
    )
    def test_a_time_belongs_to_the_next_five_minute_point(
        self, time_of_day: time, expected: int
    ) -> None:
        moment = datetime.combine(_TRADING_DATE, time_of_day, tzinfo=TAIPEI)

        assert list(_calculate_point_numbers(_QuoteTime(moment, moment), 5)) == [
            expected
        ]
