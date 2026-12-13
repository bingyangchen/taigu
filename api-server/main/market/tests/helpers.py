"""Fakes of the outside services that main.market.services calls, shared by the
market tests."""

import json
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime, time
from itertools import groupby
from typing import Any, NamedTuple
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from django.http import HttpRequest, HttpResponse
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.market import Market, ThirdPartyApi
from main.market.services import fetch_and_store_realtime_stock_info, update_securities

TAIPEI = ZoneInfo("Asia/Taipei")


def taipei_time(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=TAIPEI)


@contextmanager
def received_at(moment: datetime) -> Iterator[None]:
    """Pin the current time, which `timezone.localdate()` also reads."""
    with patch("main.market.services.timezone.localtime", return_value=moment):
        yield


def make_realtime_quote(symbol: str, day: date, **fields: str) -> dict:
    """A row of the TWSE realtime API, without any price unless `fields` gives
    one."""
    return {
        "c": symbol,
        "d": day.strftime("%Y%m%d"),
        "v": "1000",
        "y": "-",
        "z": "-",
        "a": "-",
        "b": "-",
        "u": "-",
        "w": "-",
    } | fields


def fetch_realtime_at(moment: datetime, quotes: list[dict]) -> Mock:
    """Run the realtime fetch at `moment` against a TWSE that answers `quotes`,
    and return the mock of `requests.get`."""
    response = Mock()
    response.json.return_value = {"msgArray": quotes}
    with (
        received_at(moment),
        patch("main.market.services.requests.get", return_value=response) as get,
        patch("main.market.services.TimeSeriesStockInfoCacheManager"),
    ):
        fetch_and_store_realtime_stock_info()
    return get


def get_requested_realtime_symbols(get: Mock) -> set[str]:
    """The symbols, such as tse_2330.tw, that the realtime fetch asked TWSE for."""
    prefix = ThirdPartyApi.realtime["stock"]
    return {
        symbol
        for call in get.call_args_list
        for symbol in call.args[0].removeprefix(prefix).split("|")
    }


class IsinRow(NamedTuple):
    """A security on an ISIN list (https://isin.twse.com.tw)."""

    security_id: str
    name: str
    category: str  # 有價證券別, such as 股票, 創新板, ETF, or 上市認購(售)權證
    listing_date: date
    market_label: str  # 市場別: 上市, 上市臺灣創新板, or 上櫃


def make_security_list(*rows: IsinRow) -> bytes:
    """An ISIN list page in the format and the encoding TWSE serves: a header row,
    then each 有價證券別 as a one-cell row followed by its securities."""
    html_rows = [
        "<tr align=center><td bgcolor=#D5FFD5>有價證券代號及名稱 </td>"
        "<td bgcolor=#D5FFD5>國際證券辨識號碼(ISIN Code)</td>"
        "<td bgcolor=#D5FFD5>上市日</td><td bgcolor=#D5FFD5>市場別</td>"
        "<td bgcolor=#D5FFD5>產業別</td><td bgcolor=#D5FFD5>CFICode</td>"
        "<td bgcolor=#D5FFD5>備註</td></tr>"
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


SecurityList = bytes | Exception


def fake_security_lists(tse: SecurityList, otc: SecurityList) -> Callable[..., Mock]:
    """A `requests.get` that serves the listed and the OTC ISIN list, or raises the
    exception given for one."""

    def get(url: str, **_kwargs: object) -> Mock:
        content = {
            ThirdPartyApi.security_list[Market.TSE]: tse,
            ThirdPartyApi.security_list[Market.OTC]: otc,
        }[url]
        if isinstance(content, Exception):
            raise content
        return Mock(content=content)

    return get


def make_business_page(business: str) -> str:
    """The MOPS 公司基本資料 page, which lists the 主要經營業務 in a row of its own."""
    return (
        "<html><body><table>"
        "<tr><th>公司名稱</th><td>名稱</td></tr>"
        f"<tr><th>主要經營業務</th><td>\n  {business}\n</td></tr>"
        "</table></body></html>"
    )


def update_securities_on(
    day: date, tse: SecurityList, otc: SecurityList, business: str | Exception = ""
) -> Mock:
    """Run the 22:30 update of the security table on `day`, and return the mock of
    `requests.post`, which fetches each new security's business from MOPS."""

    def post(_url: str, **_kwargs: object) -> Mock:
        if isinstance(business, Exception):
            raise business
        return Mock(text=make_business_page(business))

    with (
        received_at(taipei_time(day, 22, 30)),
        patch(
            "main.market.services.requests.get",
            side_effect=fake_security_lists(tse, otc),
        ),
        patch("main.market.services.requests.post", side_effect=post) as mock_post,
        patch("main.market.services.sleep"),
    ):
        update_securities()
    return mock_post


def call_view(
    view: Callable[[HttpRequest], HttpResponse], path: str, query: dict[str, str]
) -> dict[str, Any]:
    """Call a view that needs a login and a rate limit as a logged-in user."""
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
