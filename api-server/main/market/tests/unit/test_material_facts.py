from collections.abc import Sequence
from datetime import datetime, time, timedelta
from itertools import chain, repeat
from unittest.mock import Mock, patch

import pytest
import requests
from django.utils import timezone

from main.market import Market, ThirdPartyApi
from main.market.models import MaterialFact, Security
from main.market.services.material_facts import update_material_facts
from main.market.tests.helpers import TAIPEI, call_view
from main.stock_memo.views import list_company_info

_TIMEOUT = requests.ReadTimeout("TWSE is slow")
_SERVER_ERROR = Mock(
    raise_for_status=Mock(side_effect=requests.HTTPError("503 Server Error")),
    json=Mock(return_value=[]),
)


@pytest.mark.django_db
class TestUpdateMaterialFacts:
    @patch("requests.get")
    @patch("main.market.services.material_facts.logger")
    def test_update_material_facts_api_error(
        self, mock_logger: Mock, mock_get: Mock
    ) -> None:
        mock_get.side_effect = Exception("API Error")

        update_material_facts()

        assert mock_logger.exception.called


def _make_material_fact(
    market: str, security_id: str, title: str, published_at: datetime
) -> dict[str, str]:
    published_at = timezone.localtime(published_at)
    row = {
        "發言日期": f"{published_at.year - 1911:03d}{published_at:%m%d}",  # ROC
        "發言時間": f"{published_at:%H%M%S}",
        "說明": "說明",
    }
    if market == Market.TSE:
        # The TWSE key of the title really ends with a space.
        return row | {"公司代號": security_id, "主旨 ": title}
    return row | {"SecuritiesCompanyCode": security_id, "主旨": title}


def _an_hour_ago() -> datetime:
    return (timezone.now() - timedelta(hours=1)).replace(microsecond=0)


def _make_otc_material_fact(title: str) -> dict[str, str]:
    return _make_material_fact(
        Market.OTC,
        "6488",
        title,
        datetime.combine(timezone.localdate(), time(14, 30), tzinfo=TAIPEI),
    )


def _fetch_material_facts(
    tse_rows: list[dict] | Exception,
    otc_rows: list[dict],
    tse_failures: Sequence[Mock | Exception] = (),
) -> None:
    tse_replies = chain(
        tse_failures,
        repeat(
            tse_rows
            if isinstance(tse_rows, Exception)
            else Mock(json=Mock(return_value=tse_rows))
        ),
    )

    def get(url: str, **_kwargs: object) -> Mock:
        if url == ThirdPartyApi.material_fact[Market.OTC]:
            return Mock(json=Mock(return_value=otc_rows))
        reply = next(tse_replies)
        if isinstance(reply, Exception):
            raise reply
        return reply

    with (
        patch("requests.get", side_effect=get),
        patch("main.market.services.material_facts.sleep"),
    ):
        update_material_facts()


def _get_listed_fact_titles(sid: str) -> list[str]:
    company_info = call_view(
        list_company_info, "/api/stock-memo/company-info", {"sids": sid}
    )
    return [fact["title"] for fact in company_info[sid]["material_facts"]]


@pytest.mark.django_db
class TestUpdateMaterialFactsInDatabase:
    @pytest.fixture(autouse=True)
    def security(self) -> Security:
        Security.objects.create(id="2330", name="台積電", market=Market.TSE)
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        return Security.objects.create(
            id="6488", name="環球晶", market=Market.OTC, business=""
        )

    def test_stores_facts_of_both_markets(self) -> None:
        published_at = _an_hour_ago()

        _fetch_material_facts(
            [_make_material_fact(Market.TSE, "2330", "上市公司的消息", published_at)],
            [_make_material_fact(Market.OTC, "6488", "上櫃公司的消息", published_at)],
        )

        assert sorted(
            MaterialFact.objects.values_list(
                "security_id", "date_time", "title", "description"
            )
        ) == [
            ("2330", published_at, "上市公司的消息", "說明"),
            ("6488", published_at, "上櫃公司的消息", "說明"),
        ]

    @pytest.mark.scenario("STOCK-R12.1")
    def test_stores_a_new_fact(self) -> None:
        _fetch_material_facts([], [_make_otc_material_fact("新的重大消息")])

        assert _get_listed_fact_titles("6488") == ["新的重大消息"]

    @pytest.mark.scenario("STOCK-R12.2")
    def test_updates_a_fact_fetched_again(self) -> None:
        _fetch_material_facts([], [_make_otc_material_fact("修改前的標題")])

        _fetch_material_facts([], [_make_otc_material_fact("修改後的標題")])

        assert _get_listed_fact_titles("6488") == ["修改後的標題"]

    @pytest.mark.scenario("STOCK-R12.3")
    def test_stores_otc_facts_when_twse_fails(self) -> None:
        _fetch_material_facts(
            requests.ConnectionError("TWSE is down"),
            [_make_otc_material_fact("新的重大消息")],
        )

        assert _get_listed_fact_titles("6488") == ["新的重大消息"]

    @pytest.mark.parametrize(
        ("failures", "titles", "levels"),
        [
            ([_TIMEOUT, _SERVER_ERROR], ["新的重大消息"], ["WARNING", "WARNING"]),
            ([_TIMEOUT, _SERVER_ERROR, _TIMEOUT], [], ["WARNING", "WARNING", "ERROR"]),
        ],
    )
    def test_logs_an_error_only_when_every_attempt_fails(
        self,
        caplog: pytest.LogCaptureFixture,
        failures: list[Mock | Exception],
        titles: list[str],
        levels: list[str],
    ) -> None:
        fact = _make_material_fact(Market.TSE, "2330", "新的重大消息", _an_hour_ago())

        _fetch_material_facts([fact], [], failures)

        assert list(MaterialFact.objects.values_list("title", flat=True)) == titles
        assert [
            record.levelname for record in caplog.records if record.levelname != "INFO"
        ] == levels

    def test_a_malformed_fact_logs_its_exception_and_the_others_are_stored(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        malformed = _make_material_fact(Market.TSE, "2330", "壞掉的", _an_hour_ago())
        del malformed["說明"]

        _fetch_material_facts([malformed], [_make_otc_material_fact("新的重大消息")])

        assert _get_listed_fact_titles("6488") == ["新的重大消息"]
        assert [
            (record.levelname, record.exc_info[0])
            for record in caplog.records
            if record.exc_info
        ] == [("ERROR", KeyError)]

    @pytest.mark.scenario("STOCK-R12.4")
    def test_skips_facts_of_securities_not_in_the_table(self) -> None:
        published_at = _an_hour_ago()

        _fetch_material_facts(
            [
                _make_material_fact(Market.TSE, "2330", "台積電的消息", published_at),
                _make_material_fact(Market.TSE, "9999", "別家公司的消息", published_at),
            ],
            [],
        )

        assert _get_listed_fact_titles("2330") == ["台積電的消息"]
        assert list(MaterialFact.objects.values_list("security_id", flat=True)) == [
            "2330"
        ]
        assert not Security.objects.filter(pk="9999").exists()

    @pytest.mark.scenario("STOCK-R12.5")
    @patch("main.market.services.material_facts.logger")
    def test_keeps_one_of_two_facts_with_the_same_publish_time(
        self, mock_logger: Mock
    ) -> None:
        """
        The data holds the two facts in the order they were published, so the
        later one in the data is the one to keep.
        """
        published_at = datetime.combine(
            timezone.localdate(), time(14, 30), tzinfo=TAIPEI
        )

        _fetch_material_facts(
            [
                _make_material_fact(Market.TSE, "2317", "鴻海的第一則", published_at),
                _make_material_fact(Market.TSE, "2317", "鴻海的第二則", published_at),
                _make_material_fact(Market.TSE, "2330", "台積電的消息", published_at),
            ],
            [],
        )

        assert _get_listed_fact_titles("2317") == ["鴻海的第二則"]
        assert _get_listed_fact_titles("2330") == ["台積電的消息"]
        mock_logger.warning.assert_called_once()

    def test_skips_malformed_rows(self) -> None:
        published_at = _an_hour_ago()
        malformed_rows = [
            _make_material_fact(Market.TSE, "2330", "日期錯誤", published_at)
            | {"發言日期": "abc"},
            {
                key: value
                for key, value in _make_material_fact(
                    Market.TSE, "2330", "沒有說明", published_at
                ).items()
                if key != "說明"
            },
            {
                key: value
                for key, value in _make_material_fact(
                    Market.TSE, "2330", "沒有公司代號", published_at
                ).items()
                if key != "公司代號"
            },
        ]

        _fetch_material_facts(
            [
                *malformed_rows,
                _make_material_fact(Market.TSE, "2317", "鴻海的消息", published_at),
            ],
            [],
        )

        assert list(MaterialFact.objects.values_list("title", flat=True)) == [
            "鴻海的消息"
        ]

    @pytest.mark.scenario("STOCK-R13.1", "STOCK-R13.2")
    def test_deletes_facts_published_more_than_30_days_ago(
        self, security: Security
    ) -> None:
        now = timezone.now()
        for title, age in (
            ("30 天又 2 小時前的重大消息", timedelta(days=30, hours=2)),
            ("29 天又 20 小時前的重大消息", timedelta(days=29, hours=20)),
        ):
            MaterialFact.objects.create(
                security=security, date_time=now - age, title=title, description=""
            )

        _fetch_material_facts([], [])

        assert _get_listed_fact_titles("6488") == ["29 天又 20 小時前的重大消息"]
