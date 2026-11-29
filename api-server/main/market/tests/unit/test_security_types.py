from collections.abc import Callable
from io import StringIO
from unittest.mock import Mock, patch

import pytest
from django.core.management import call_command

from main.market import SecurityType, TradeType
from main.market.models import Company
from main.market.services import backfill_security_types, update_company_list


def _make_isin_lookup_page(sid: str, name: str, market: str, category: str) -> str:
    """A TWSE single-security ISIN lookup page in the format seen in 2026-11."""
    return f"""
    <html><body>
    <TABLE class='h4' align=center>
      <tr align=center>
        <td>頁面編號</td><td>國際證券編碼</td><td>有價證券代號</td>
        <td>有價證券名稱</td><td>市場別</td><td>有價證券別</td><td>產業別</td>
        <td>公開發行/上市(櫃)/發行日</td><td>CFICode</td><td>備 註</td>
      </tr>
      <tr>
        <td>1</td><td>TW0000000000</td><td>{sid}</td><td>{name}</td>
        <td>{market}</td><td>{category}</td><td></td><td>2020/07/20</td>
        <td>CEOJEU</td><td></td>
      </tr>
    </table>
    </body></html>
    """


def _make_post(pages: dict[str, str]) -> Callable[..., Mock]:
    """A `requests.post` that answers each stock's ISIN lookup with its page."""

    def post(url: str, **_kwargs: object) -> Mock:
        for sid, page in pages.items():
            if url.endswith(f"owncode={sid}"):
                return Mock(text=page)
        # The business lookup of MOPS; an empty page leaves the business blank.
        return Mock(text="<html></html>")

    return post


def _make_security_list(sections: dict[str, list[str]]) -> bytes:
    """A TWSE security list page in the format seen in 2026-11, encoded in MS950."""
    rows = [
        "<tr><td>有價證券代號及名稱</td><td>國際證券辨識號碼(ISIN Code)</td>"
        "<td>上市日</td><td>市場別</td><td>產業別</td><td>CFICode</td><td>備註</td></tr>"
    ]
    for category, sids in sections.items():
        rows.append(f"<tr><td colspan=7><B>{category}<B></td></tr>")
        rows.extend(
            f"<tr><td>{sid}　名稱</td><td>TW0000000000</td><td>2020/01/01</td>"
            "<td>上市</td><td></td><td>ESVUFR</td><td></td></tr>"
            for sid in sids
        )
    return f"<html><body><table>{''.join(rows)}</table></body></html>".encode("ms950")


@pytest.mark.django_db
class TestSecurityTypeOfNewStocks:
    @pytest.mark.scenario("MKT-R23.1")
    @patch("main.market.services.sleep")
    @patch("main.market.models.requests.post")
    @patch("main.market.services.requests.get")
    def test_cron_job_adds_etf_with_its_security_type(
        self, mock_get: Mock, mock_post: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = [
            Mock(json=Mock(return_value=[{"Code": "00878"}])),
            Mock(json=Mock(return_value=[])),
        ]
        mock_post.side_effect = _make_post(
            {"00878": _make_isin_lookup_page("00878", "國泰永續高股息", "上市", "ETF")}
        )

        update_company_list()

        company = Company.objects.get(pk="00878")
        assert company.security_type == SecurityType.ETF

    @pytest.mark.scenario("MKT-R23.2", "MKT-R23.3")
    @pytest.mark.parametrize(
        ("sid", "category", "expected"),
        [
            ("00679B", "ETF", SecurityType.BOND_ETF),
            ("00680L", "ETF", SecurityType.ETF),
            ("2881A", "特別股", SecurityType.STOCK),
            ("01001T", "受益證券-不動產投資信託", SecurityType.REIT),
        ],
    )
    @patch("main.market.models.requests.post")
    def test_adds_stock_with_security_type_of_its_category_and_id(
        self, mock_post: Mock, sid: str, category: str, expected: str
    ) -> None:
        mock_post.side_effect = _make_post(
            {sid: _make_isin_lookup_page(sid, "名稱", "上櫃", category)}
        )

        company, created = Company.objects.get_or_create(pk=sid)

        assert created
        assert company.security_type == expected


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
    @patch("main.market.services.requests.get")
    def test_writes_security_types_of_unclassified_stocks_only(
        self, mock_get: Mock
    ) -> None:
        Company.objects.create(stock_id="2330", name="台積電", trade_type=TradeType.TSE)
        Company.objects.create(stock_id="00679B", name="元大美債20年")
        Company.objects.create(
            stock_id="0050", name="元大台灣50", security_type=SecurityType.STOCK
        )
        Company.objects.create(stock_id="T01", name="測試股票")
        mock_get.side_effect = [
            Mock(
                content=_make_security_list(
                    {"股票": ["2330"], "ETF": ["0050"], "上市認購(售)權證": ["030000"]}
                )
            ),
            Mock(content=_make_security_list({"ETF": ["00679B"]})),
        ]

        count = backfill_security_types()

        assert count == 2
        assert Company.objects.get(pk="2330").security_type == SecurityType.STOCK
        assert Company.objects.get(pk="00679B").security_type == SecurityType.BOND_ETF
        # A type that is already written is kept.
        assert Company.objects.get(pk="0050").security_type == SecurityType.STOCK
        # A stock missing from both lists stays unclassified.
        assert Company.objects.get(pk="T01").security_type is None

    @patch("main.market.services.requests.get")
    def test_command_prints_how_many_it_wrote(self, mock_get: Mock) -> None:
        Company.objects.create(stock_id="2330", name="台積電", trade_type=TradeType.TSE)
        mock_get.side_effect = [
            Mock(content=_make_security_list({"股票": ["2330"]})),
            Mock(content=_make_security_list({})),
        ]
        stdout = StringIO()

        call_command("backfill_security_types", stdout=stdout)

        assert stdout.getvalue() == "Wrote the security types of 1 stocks.\n"
