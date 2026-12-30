import json
from datetime import date, timedelta

import pytest
import requests
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.core.data_change import append_data_change_log
from main.core.models import DataChangeLog
from main.market import Market, SecurityType
from main.market.models import History, Security
from main.market.services.securities_history import update_securities_history
from main.market.tests.helpers import (
    IsinRow,
    call_view,
    fetch_realtime_at,
    get_requested_realtime_symbols,
    make_realtime_quote,
    make_security_list,
    received_at,
    taipei_time,
    update_securities_on,
)
from main.market.views import current_stock_info, search
from main.stock_memo.views import list_company_info
from main.trade_record.models import TradeRecord
from main.trade_record.views import _list as list_trade_records

_SUNDAY = date(2026, 12, 13)
_MONDAY = _SUNDAY + timedelta(days=1)
_TUESDAY = _SUNDAY + timedelta(days=2)
_LONG_AGO = date(2010, 1, 4)

# Each test's lists also carry a security it does not look at, because the update
# refuses a list without any security (MKT-R10.7).
_TSMC = IsinRow("2330", "台積電", "股票", _LONG_AGO, "上市")
_GLOBALWAFERS = IsinRow("6488", "環球晶", "股票", _LONG_AGO, "上櫃")


def _search(keyword: str) -> list[dict]:
    return call_view(search, "/api/market/search", {"keyword": keyword})["data"]


def _get_current_stock_info(sid: str) -> dict:
    return call_view(
        current_stock_info, "/api/market/current-stock-info", {"sids": sid}
    )[sid]


def _get_security_states() -> list[tuple]:
    return list(
        Security.objects.order_by("pk").values_list(
            "pk", "name", "market", "is_delisted"
        )
    )


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R10.1")
def test_new_stock_is_listed_at_zero_until_its_first_quote() -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            IsinRow("1101", "台泥", "股票", _LONG_AGO, "上市"),
            IsinRow("046519", "某某權證", "上市認購(售)權證", _LONG_AGO, "上市"),
        ),
        otc=make_security_list(_GLOBALWAFERS),
    )

    assert not Security.objects.filter(pk="046519").exists()
    assert _search("1101") == [
        {
            "sid": "1101",
            "name": "台泥",
            "quantity": 0,
            "close": 0,
            "fluct_price": 0,
            "is_delisted": False,
        }
    ]

    fetch_realtime_at(
        taipei_time(_MONDAY, 10),
        [make_realtime_quote("1101", _MONDAY, y="39.5", z="40")],
    )

    assert _search("1101")[0]["close"] == 40


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R10.2")
def test_innovation_board_stock_is_added_as_listed() -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("7610", "聯友金屬-創", "創新板", _LONG_AGO, "上市臺灣創新板")
        ),
        otc=make_security_list(_GLOBALWAFERS),
    )

    security = Security.objects.get(pk="7610")
    assert (security.market, security.security_type) == (Market.TSE, SecurityType.STOCK)
    assert [(item["sid"], item["name"]) for item in _search("7610")] == [
        ("7610", "聯友金屬-創")
    ]


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R10.3")
def test_stock_moving_to_the_listed_market_is_quoted_there_from_listing() -> None:
    Security.objects.create(id="6589", name="台康生技", market=Market.OTC)

    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("6589", "台康生技", "股票", _MONDAY, "上市")
        ),
        otc=make_security_list(IsinRow("6589", "台康生技", "股票", _LONG_AGO, "上櫃")),
    )

    assert Security.objects.get(pk="6589").market == Market.TSE

    request = fetch_realtime_at(
        taipei_time(_MONDAY, 10),
        [make_realtime_quote("6589", _MONDAY, y="60", z="61.5")],
    )
    with received_at(taipei_time(_MONDAY, 15)):
        update_securities_history()

    symbols = get_requested_realtime_symbols(request)
    assert "tse_6589.tw" in symbols
    assert "otc_6589.tw" not in symbols
    assert Security.objects.get(pk="6589").price == 61.5
    assert list(
        History.objects.filter(security_id="6589").values_list("date", "close_price")
    ) == [(_MONDAY, 61.5)]


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R10.4")
def test_market_stays_until_the_eve_of_the_new_listing_date() -> None:
    Security.objects.create(id="6589", name="台康生技", market=Market.OTC)

    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("6589", "台康生技", "股票", _TUESDAY, "上市")
        ),
        otc=make_security_list(IsinRow("6589", "台康生技", "股票", _LONG_AGO, "上櫃")),
    )

    assert Security.objects.get(pk="6589").market == Market.OTC


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R10.5")
def test_stock_off_the_otc_list_before_its_listing_date_keeps_its_market() -> None:
    Security.objects.create(id="6589", name="台康生技", market=Market.OTC)

    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("6589", "台康生技", "股票", _TUESDAY, "上市")
        ),
        otc=make_security_list(_GLOBALWAFERS),
    )

    security = Security.objects.get(pk="6589")
    assert (security.market, security.is_delisted) == (Market.OTC, False)


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R10.6")
def test_renamed_security_reaches_synced_trade_records_and_search() -> None:
    user = User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="device_a_user",
        email="device_a@example.com",
        username="device_a_user",
    )
    Security.objects.create(id="1721", name="三晃", market=Market.TSE)
    Security.objects.create(id="2330", name="台積電", market=Market.TSE)
    renamed_record, unrenamed_record = (
        TradeRecord.objects.create(
            owner=user,
            security_id=sid,
            deal_time=date(2026, 12, 1),
            deal_price=50,
            deal_quantity=1000,
            handling_fee=20,
        )
        for sid in ("1721", "2330")
    )
    for record in (renamed_record, unrenamed_record):
        append_data_change_log(
            user=user,
            subject=DataChangeLog.Subject.TRADE_RECORD,
            subject_id=record.pk,
            operation=DataChangeLog.Operation.UPSERT,
        )
    request = RequestFactory().get("/api/trade-records/")
    request.user = user
    snapshot = json.loads(list_trade_records(request).getvalue())
    assert {row["company_name"] for row in snapshot["updates"]} == {"三晃", "台積電"}

    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("1721", "國慶科技", "股票", _LONG_AGO, "上市")
        ),
        otc=make_security_list(_GLOBALWAFERS),
    )

    assert list(
        DataChangeLog.objects.filter(
            revision__gt=snapshot["last_revision"]
        ).values_list("user_id", "subject", "subject_id", "operation")
    ) == [
        (
            user.pk,
            DataChangeLog.Subject.TRADE_RECORD,
            str(renamed_record.pk),
            DataChangeLog.Operation.UPSERT,
        )
    ]
    request = RequestFactory().get(
        "/api/trade-records/", {"since_revision": snapshot["last_revision"]}
    )
    request.user = user
    delta = json.loads(list_trade_records(request).content)
    assert delta["is_full_snapshot"] is False
    assert [(row["id"], row["company_name"]) for row in delta["updates"]] == [
        (renamed_record.pk, "國慶科技")
    ]
    assert [item["name"] for item in _search("1721")] == ["國慶科技"]


_TABLE_BEFORE_A_FAILED_UPDATE = [
    # Off both lists, so a completed update would mark it delisted.
    IsinRow("2888", "新光金", "股票", _LONG_AGO, "上市"),
    # Renamed on the listed list.
    IsinRow("1721", "三晃", "股票", _LONG_AGO, "上市"),
    # Moved to the listed market on the listed list.
    IsinRow("6589", "台康生技", "股票", _LONG_AGO, "上櫃"),
]


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R10.7")
@pytest.mark.parametrize(
    ("tse", "otc", "error"),
    [
        (
            "full list",
            requests.ConnectionError("TPEx is down"),
            requests.ConnectionError,
        ),
        (requests.ReadTimeout("TWSE is slow"), "full list", requests.ReadTimeout),
        ("full list", make_security_list(), ValueError),
        (make_security_list(), "full list", ValueError),
    ],
    ids=["otc_fails", "tse_fails", "otc_empty", "tse_empty"],
)
def test_failed_or_empty_list_changes_nothing(
    tse: bytes | Exception | str, otc: bytes | Exception | str, error: type[Exception]
) -> None:
    for row in _TABLE_BEFORE_A_FAILED_UPDATE:
        Security.objects.create(
            id=row.security_id,
            name=row.name,
            market=Market.OTC if row.market_label == "上櫃" else Market.TSE,
        )
    states_before = _get_security_states()
    full_list = make_security_list(
        IsinRow("1101", "台泥", "股票", _LONG_AGO, "上市"),
        IsinRow("1721", "國慶科技", "股票", _LONG_AGO, "上市"),
        IsinRow("6589", "台康生技", "股票", _LONG_AGO, "上市"),
    )

    with pytest.raises(error):
        update_securities_on(
            _SUNDAY,
            tse=full_list if tse == "full list" else tse,
            otc=full_list if otc == "full list" else otc,
        )

    assert _get_security_states() == states_before


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R10.8")
def test_new_stock_joins_on_the_eve_of_its_listing_date() -> None:
    lists = {
        "tse": make_security_list(_TSMC),
        "otc": make_security_list(
            IsinRow("00993B", "新債券ETF", "ETF", _TUESDAY, "上櫃")
        ),
    }

    update_securities_on(_SUNDAY, **lists)

    assert not Security.objects.filter(pk="00993B").exists()
    assert _search("00993B") == []

    update_securities_on(_MONDAY, **lists)

    assert Security.objects.get(pk="00993B").market == Market.OTC
    assert _search("00993B") == [
        {
            "sid": "00993B",
            "name": "新債券ETF",
            "quantity": 0,
            "close": 0,
            "fluct_price": 0,
            "is_delisted": False,
        }
    ]

    request = fetch_realtime_at(
        taipei_time(_TUESDAY, 10),
        [make_realtime_quote("00993B", _TUESDAY, y="15", z="15.05")],
    )
    with received_at(taipei_time(_TUESDAY, 15)):
        update_securities_history()

    assert "otc_00993B.tw" in get_requested_realtime_symbols(request)
    assert list(
        History.objects.filter(security_id="00993B").values_list("date", "close_price")
    ) == [(_TUESDAY, 15.05)]


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R25.1")
def test_delisted_stock_keeps_its_last_quote_and_is_no_longer_fetched() -> None:
    last_trading_day = _SUNDAY - timedelta(days=2)
    Security.objects.create(
        id="2888",
        name="新光金",
        market=Market.TSE,
        quote_date=last_trading_day,
        quantity=30_000_000,
        price=11.8,
        fluct_price=-0.1,
    )

    update_securities_on(
        _SUNDAY, tse=make_security_list(_TSMC), otc=make_security_list(_GLOBALWAFERS)
    )
    request = fetch_realtime_at(
        taipei_time(_MONDAY, 10),
        [make_realtime_quote("2330", _MONDAY, y="1000", z="1005")],
    )

    assert not any(
        symbol.endswith("_2888.tw")
        for symbol in get_requested_realtime_symbols(request)
    )
    assert _search("2888") == [
        {
            "sid": "2888",
            "name": "新光金",
            "quantity": 30_000_000,
            "close": 11.8,
            "fluct_price": -0.1,
            "is_delisted": True,
        }
    ]
    info = _get_current_stock_info("2888")
    assert (info["close"], info["date"], info["is_delisted"]) == (
        11.8,
        last_trading_day.isoformat(),
        True,
    )


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R25.2")
@pytest.mark.parametrize(
    "listing_date",
    [_MONDAY, _SUNDAY + timedelta(days=7)],
    ids=["listed_tomorrow", "listed_after_tomorrow"],
)
def test_delisted_stock_back_on_a_list_is_listed_again(listing_date: date) -> None:
    Security.objects.create(
        id="2888",
        name="新光金",
        market=Market.TSE,
        is_delisted=True,
        quote_date=_SUNDAY - timedelta(days=30),
        quantity=0,
        price=11.8,
        fluct_price=0,
    )

    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC, IsinRow("2888", "新光金", "股票", listing_date, "上市")
        ),
        otc=make_security_list(_GLOBALWAFERS),
    )
    request = fetch_realtime_at(
        taipei_time(_MONDAY, 10),
        [make_realtime_quote("2888", _MONDAY, y="11.8", z="12")],
    )

    assert "tse_2888.tw" in get_requested_realtime_symbols(request)
    [item] = _search("2888")
    assert (item["close"], item["is_delisted"]) == (12, False)


@pytest.mark.django_db
@pytest.mark.scenario("MKT-R25.5")
def test_delisted_stock_never_quoted_is_found_at_zero() -> None:
    Security.objects.create(id="6251", name="定穎", market=Market.OTC)

    update_securities_on(
        _SUNDAY, tse=make_security_list(_TSMC), otc=make_security_list(_GLOBALWAFERS)
    )

    assert _search("6251") == [
        {
            "sid": "6251",
            "name": "定穎",
            "quantity": 0,
            "close": 0,
            "fluct_price": 0,
            "is_delisted": True,
        }
    ]
    info = _get_current_stock_info("6251")
    assert (info["date"], info["is_delisted"]) == (None, True)


def _get_errors(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [
        record.getMessage() for record in caplog.records if record.levelname == "ERROR"
    ]


def _get_business(sid: str) -> str:
    return call_view(list_company_info, "/api/stock-memo/company-info", {"sids": sid})[
        sid
    ]["business"]


@pytest.mark.django_db
@pytest.mark.scenario("STOCK-R11.1")
def test_new_security_has_no_business_when_mops_does_not_answer() -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(_TSMC),
        otc=make_security_list(_GLOBALWAFERS),
        business=requests.ReadTimeout("MOPS does not answer"),
    )

    assert _get_business("2330") == ""


@pytest.mark.django_db
def test_logs_the_exception_when_mops_does_not_answer(
    caplog: pytest.LogCaptureFixture,
) -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(_TSMC),
        otc=make_security_list(_GLOBALWAFERS),
        business=requests.ReadTimeout("MOPS does not answer"),
    )

    assert [
        (record.levelname, record.exc_info[0])
        for record in caplog.records
        if record.exc_info
    ] == [("ERROR", requests.ReadTimeout)] * 2


@pytest.mark.django_db
def test_new_security_gets_its_business_from_mops() -> None:
    mock_post = update_securities_on(
        _SUNDAY,
        tse=make_security_list(_TSMC),
        otc=make_security_list(_GLOBALWAFERS),
        business="依客戶之訂單 與其提供之產品設計",
    )

    assert _get_business("2330") == "依客戶之訂單與其提供之產品設計"
    assert sorted(
        call.kwargs["data"]["co_id"] for call in mock_post.call_args_list
    ) == ["2330", "6488"]


@pytest.mark.django_db
def test_logs_an_error_when_mops_answers_without_a_company_s_business(
    caplog: pytest.LogCaptureFixture,
) -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            _TSMC,
            IsinRow("7610", "聯友金屬-創", "創新板", _LONG_AGO, "上市臺灣創新板"),
            IsinRow("9103", "美德醫療-DR", "臺灣存託憑證(TDR)", _LONG_AGO, "上市"),
            IsinRow("2881A", "富邦特", "特別股", _LONG_AGO, "上市"),
            IsinRow("0050", "元大台灣50", "ETF", _LONG_AGO, "上市"),
        ),
        otc=make_security_list(
            IsinRow("006201", "元大富櫃50", "ETF", _LONG_AGO, "上櫃")
        ),
        business="",
    )

    assert _get_errors(caplog) == [
        f"MOPS answered without the business of {security_id}"
        for security_id in ("2330", "7610", "9103")
    ]


@pytest.mark.django_db
def test_logs_an_error_for_an_unknown_category(
    caplog: pytest.LogCaptureFixture,
) -> None:
    update_securities_on(
        _SUNDAY,
        tse=make_security_list(
            IsinRow("9999", "新證券", "新的類別", _LONG_AGO, "上市")
        ),
        otc=make_security_list(_GLOBALWAFERS),
        business="業務",
    )

    assert Security.objects.get(pk="9999").security_type is None
    [error] = _get_errors(caplog)
    assert error.startswith("9999 has the category 新的類別, which")


@pytest.mark.django_db
def test_existing_security_is_not_fetched_from_mops_again() -> None:
    Security.objects.create(
        id="2330", name="台積電", market=Market.TSE, business="舊的"
    )
    Security.objects.create(id="6488", name="環球晶", market=Market.OTC, business="")

    mock_post = update_securities_on(
        _SUNDAY,
        tse=make_security_list(_TSMC),
        otc=make_security_list(_GLOBALWAFERS),
        business="新的",
    )

    mock_post.assert_not_called()
    assert _get_business("2330") == "舊的"
