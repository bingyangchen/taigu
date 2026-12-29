import io
import json
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime, time
from http import HTTPStatus
from itertools import groupby
from typing import Any, NamedTuple
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

import requests
import urllib3
from django.http import HttpRequest, HttpResponse
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.market import Market, ThirdPartyApi
from main.market.services.realtime_quotes import RealtimeQuoteFetcher
from main.market.services.securities import update_securities

TAIPEI = ZoneInfo("Asia/Taipei")


def taipei_time(day: date, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute, second), tzinfo=TAIPEI)


@contextmanager
def received_at(moment: datetime) -> Iterator[None]:
    """Pins the current time, which `timezone.localdate()` also reads."""
    with patch("django.utils.timezone.localtime", return_value=moment):
        yield


def make_realtime_quote(
    security_id: str, day: date, last_traded_price: str | None = None, **fields: str
) -> dict:
    """
    `z` is the price of the latest match. Pass `last_traded_price` for a security that
    traded before the latest match but not in it.
    """
    quote: dict = {
        "c": security_id,
        "d": day.strftime("%Y%m%d"),
        "v": "1000" if last_traded_price or "z" in fields else "0",
        "y": "-",
        "z": "-",
        "a": "-",
        "b": "-",
    } | fields
    if last_traded_price:
        quote["trade"] = {"z": last_traded_price}
    return quote


def make_quote_time(moment: datetime) -> str:
    return str(int(moment.timestamp() * 1000))


TWSE_CLOSED_RESPONSE = {"stat": "很抱歉，沒有符合條件的資料!"}


def make_json_response(payload: dict) -> Mock:
    response = Mock()
    response.json.return_value = payload
    return response


def make_realtime_response(
    quotes: list[dict], quoted_at: datetime
) -> urllib3.HTTPResponse:
    rows = [{"tlong": make_quote_time(quoted_at)} | quote for quote in quotes]
    body = json.dumps({"rtcode": "0000", "msgArray": rows}).encode()
    return urllib3.HTTPResponse(body, status=HTTPStatus.OK)


def fetch_realtime_at(
    moment: datetime, quotes: list[dict], fetcher: RealtimeQuoteFetcher | None = None
) -> Mock:
    with (
        patch(
            "urllib3.PoolManager.request",
            return_value=make_realtime_response(quotes, moment),
        ) as request,
        patch("main.market.services.realtime_quotes.IntradayPricesCacheManager"),
    ):
        fetcher = fetcher or RealtimeQuoteFetcher()
        fetcher.store(moment, fetcher.request(fetcher.security_id_to_symbol))
    return request


def parse_realtime_symbols(url: str) -> list[str]:
    return url.removeprefix(ThirdPartyApi.realtime["stock"]).split("|")


def get_requested_realtime_symbols(request: Mock) -> set[str]:
    return {
        symbol
        for call in request.call_args_list
        for symbol in parse_realtime_symbols(call.args[1])
    }


class IsinRow(NamedTuple):
    security_id: str
    name: str
    category: str
    listing_date: date
    market_label: str


def make_security_list(*rows: IsinRow) -> bytes:
    html_rows = [
        (
            "<tr align=center><td bgcolor=#D5FFD5>有價證券代號及名稱 </td>"
            "<td bgcolor=#D5FFD5>國際證券辨識號碼(ISIN Code)</td>"
            "<td bgcolor=#D5FFD5>上市日</td><td bgcolor=#D5FFD5>市場別</td>"
            "<td bgcolor=#D5FFD5>產業別</td><td bgcolor=#D5FFD5>CFICode</td>"
            "<td bgcolor=#D5FFD5>備註</td></tr>"
        )
    ]
    for category, group in groupby(rows, key=lambda row: row.category):
        html_rows.append(
            f"<tr><td bgcolor=#FAFAD2 colspan=7 ><B> {category} <B> </td></tr>"
        )
        html_rows.extend(
            f"<tr><td bgcolor=#FAFAD2>{row.security_id}　{row.name}</td>"
            f"<td bgcolor=#FAFAD2>TW000{row.security_id}0</td>"
            f"<td bgcolor=#FAFAD2>{row.listing_date:%Y/%m/%d}</td>"
            f"<td bgcolor=#FAFAD2>{row.market_label}</td>"
            "<td bgcolor=#FAFAD2></td><td bgcolor=#FAFAD2>ESVUFR</td>"
            "<td bgcolor=#FAFAD2></td></tr>"
            for row in group
        )
    page = (
        "<html><head><meta http-equiv='Content-Type' content='text/html; "
        "charset=MS950'></head><body><table class='h4' align=center>"
        f"{''.join(html_rows)}</table></body></html>"
    )
    return page.encode("ms950")


class _OneByteReader(io.BytesIO):
    def read(self, size: int | None = -1) -> bytes:
        return super().read(1 if size is None or size < 0 else min(size, 1))


def make_security_list_response(content: bytes) -> requests.Response:
    """
    Serves the list one byte per read, so every multi-byte character is split
    across chunks, as a character in a large list can be at a chunk's edge.
    """
    response = requests.Response()
    response.status_code = 200
    response.raw = _OneByteReader(content)
    return response


SecurityList = bytes | Exception


def fake_security_lists(
    tse: SecurityList, otc: SecurityList
) -> Callable[..., requests.Response]:
    def get(url: str, **_kwargs: object) -> requests.Response:
        content = {
            ThirdPartyApi.security_list[Market.TSE]: tse,
            ThirdPartyApi.security_list[Market.OTC]: otc,
        }[url]
        if isinstance(content, Exception):
            raise content
        return make_security_list_response(content)

    return get


def make_business_page(business: str) -> str:
    return (
        "<html><body><table>"
        "<tr><th>公司名稱</th><td>名稱</td></tr>"
        f"<tr><th>主要經營業務</th><td>\n  {business}\n</td></tr>"
        "</table></body></html>"
    )


def update_securities_on(
    day: date, tse: SecurityList, otc: SecurityList, business: str | Exception = ""
) -> Mock:
    def post(_url: str, **_kwargs: object) -> Mock:
        if isinstance(business, Exception):
            raise business
        return Mock(text=make_business_page(business))

    with (
        received_at(taipei_time(day, 22, 30)),
        patch("requests.get", side_effect=fake_security_lists(tse, otc)),
        patch("requests.post", side_effect=post) as mock_post,
        patch("main.market.services.securities.sleep"),
    ):
        update_securities()
    return mock_post


def call_view(
    view: Callable[[HttpRequest], HttpResponse], path: str, query: dict[str, str]
) -> dict[str, Any]:
    request = RequestFactory().get(path, query)
    request.user = User.objects.filter(
        oauth_id="view_user"
    ).first() or User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="view_user",
        email="view@example.com",
        username="viewuser",
    )
    with patch("main.core.decorators.rate_limit.LUA_SCRIPT", Mock(return_value=1)):
        response = view(request)
    return json.loads(response.content)
