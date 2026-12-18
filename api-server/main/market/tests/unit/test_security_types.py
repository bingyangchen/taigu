from datetime import date
from io import StringIO
from unittest.mock import Mock, patch

import pytest
from django.core.management import call_command

from main.market import Market, SecurityType
from main.market.models import Security
from main.market.services.securities import backfill_security_types
from main.market.tests.helpers import (
    IsinRow,
    make_security_list,
    make_security_list_response,
    update_securities_on,
)

_TODAY = date(2026, 12, 13)
_LISTED_BEFORE = date(2020, 7, 20)


def _make_listed_row(security_id: str, category: str) -> IsinRow:
    return IsinRow(security_id, "名稱", category, _LISTED_BEFORE, "上市")


@pytest.mark.django_db
class TestSecurityTypeOfNewStocks:
    @pytest.mark.scenario("MKT-R23.1")
    def test_cron_job_adds_etf_with_its_security_type(self) -> None:
        update_securities_on(
            _TODAY,
            tse=make_security_list(
                IsinRow("00878", "國泰永續高股息", "ETF", _LISTED_BEFORE, "上市")
            ),
            otc=make_security_list(_make_listed_row("6488", "股票")),
        )

        security = Security.objects.get(pk="00878")
        assert security.security_type == SecurityType.ETF

    @pytest.mark.scenario("MKT-R23.2", "MKT-R23.3")
    def test_adds_stocks_with_security_type_of_their_category_and_id(self) -> None:
        update_securities_on(
            _TODAY,
            tse=make_security_list(
                _make_listed_row("2881A", "特別股"),
                _make_listed_row("00679B", "ETF"),
                _make_listed_row("00680L", "ETF"),
                _make_listed_row("01001T", "受益證券-不動產投資信託"),
            ),
            otc=make_security_list(_make_listed_row("6488", "股票")),
        )

        assert dict(Security.objects.values_list("pk", "security_type")) == {
            "00679B": SecurityType.BOND_ETF,
            "00680L": SecurityType.ETF,
            "2881A": SecurityType.STOCK,
            "01001T": SecurityType.REIT,
            "6488": SecurityType.STOCK,
        }


class TestClassify:
    @pytest.mark.parametrize(
        ("category", "sid", "expected"),
        [
            ("股票", "2330", SecurityType.STOCK),
            ("創新板", "6987", SecurityType.STOCK),
            ("特別股", "2881A", SecurityType.STOCK),
            ("ETF", "0050", SecurityType.ETF),
            ("ETF", "00679B", SecurityType.BOND_ETF),
            ("ETF", "00953C", SecurityType.BOND_ETF),
            ("ETF", "00980D", SecurityType.ACTIVE_BOND_ETF),
            ("ETF", "00680L", SecurityType.ETF),
            ("ETF", "00681R", SecurityType.ETF),
            ("臺灣存託憑證(TDR)", "910322", SecurityType.TDR),
            ("受益證券-不動產投資信託", "01001T", SecurityType.REIT),
            ("受益證券-資產基礎證券", "01042T", SecurityType.ABS),
            ("ETN", "020000", SecurityType.ETN),
            ("上市認購(售)權證", "030000", None),
            ("", "T01", None),
        ],
    )
    def test_classify(self, category: str, sid: str, expected: str | None) -> None:
        assert SecurityType.classify(category, sid) == expected


@pytest.mark.django_db
class TestBackfillSecurityTypes:
    @patch("requests.get")
    def test_writes_security_types_of_unclassified_stocks_only(
        self, mock_get: Mock
    ) -> None:
        Security.objects.create(id="2330", name="台積電", market=Market.TSE)
        Security.objects.create(id="00679B", name="元大美債20年")
        Security.objects.create(
            id="0050", name="元大台灣50", security_type=SecurityType.STOCK
        )
        Security.objects.create(id="T01", name="測試股票")
        mock_get.side_effect = [
            make_security_list_response(
                make_security_list(
                    _make_listed_row("2330", "股票"),
                    _make_listed_row("0050", "ETF"),
                    _make_listed_row("030000", "上市認購(售)權證"),
                )
            ),
            make_security_list_response(
                make_security_list(_make_listed_row("00679B", "ETF"))
            ),
        ]

        count = backfill_security_types()

        assert count == 2
        assert Security.objects.get(pk="2330").security_type == SecurityType.STOCK
        assert Security.objects.get(pk="00679B").security_type == SecurityType.BOND_ETF
        assert Security.objects.get(pk="0050").security_type == SecurityType.STOCK
        assert Security.objects.get(pk="T01").security_type is None

    @patch("requests.get")
    def test_command_prints_how_many_it_wrote(self, mock_get: Mock) -> None:
        Security.objects.create(id="2330", name="台積電", market=Market.TSE)
        mock_get.side_effect = [
            make_security_list_response(
                make_security_list(_make_listed_row("2330", "股票"))
            ),
            make_security_list_response(make_security_list()),
        ]
        stdout = StringIO()

        call_command("backfill_security_types", stdout=stdout)

        assert stdout.getvalue() == "Wrote the security types of 1 stocks.\n"
