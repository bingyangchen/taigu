from collections import defaultdict
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from main.account import OAuthOrganization
from main.account.models import User
from main.account.services.dev_test_account import (
    get_dev_test_account,
    get_or_create_dev_test_account,
)
from main.billing.models import BillingProfile
from main.cash_dividend.models import CashDividendRecord
from main.core.models import DataChangeLog
from main.env import Env, env
from main.favorite.models import Favorite
from main.handling_fee.models import HandlingFeeDiscountRecord
from main.market import Frequency, Market, SecurityType
from main.market.models import History, Security
from main.stock_memo.models import StockMemo
from main.trade_plan.models import TradePlan
from main.trade_record.models import TradeRecord

_SECURITY_ID_TO_PRICE = {
    "2330": 1450.0,
    "2317": 210.5,
    "2454": 1405.0,
    "0050": 62.2,
    "0056": 35.12,
    "00878": 21.83,
    "2412": 128.5,
    "2881": 88.3,
    "2882": 61.4,
    "2886": 40.15,
    "1301": 45.6,
    "2603": 210.0,
    "3008": 2160.0,
    "2308": 980.0,
    "006208": 115.25,
    "2357": 607.0,
    "2382": 294.5,
    "3711": 228.0,
    "2891": 44.35,
    "00919": 21.83,
}
_LATEST_DATE = date(2026, 12, 4)

# A year of weekdays, as dense as the real market history.
_TRADING_DAYS = [
    day
    for day in (_LATEST_DATE - timedelta(days=offset) for offset in range(365))
    if day.weekday() < 5
]


def _create_market_data(
    *,
    skipped_security_id: str | None = None,
    unclassified_security_id: str | None = None,
) -> None:
    for security_id, price in _SECURITY_ID_TO_PRICE.items():
        Security.objects.create(
            id=security_id,
            name=security_id,
            market=Market.TSE,
            security_type=(
                None
                if security_id == unclassified_security_id
                else SecurityType.ETF
                if security_id.startswith("00")
                else SecurityType.STOCK
            ),
        )
        if security_id == skipped_security_id:
            continue
        History.objects.bulk_create(
            History(
                security_id=security_id,
                frequency=Frequency.DAILY,
                date=day,
                quantity=0,
                close_price=round(price * (1 + index / 500), 2),
            )
            for index, day in enumerate(_TRADING_DAYS)
        )


def _run_command(*args: str) -> str:
    stdout = StringIO()
    call_command("dev_test_account_data", *args, stdout=stdout)
    return stdout.getvalue()


def _get_user_data(user: User) -> dict[str, list[tuple]]:
    return {
        "trade_records": list(
            user.trade_records.order_by("pk").values_list(
                "security_id",
                "deal_time",
                "deal_price",
                "deal_quantity",
                "handling_fee",
            )
        ),
        "cash_dividend_records": list(
            user.cash_dividend_records.order_by("pk").values_list(
                "security_id", "deal_time", "cash_dividend"
            )
        ),
        "handling_fee_discount_records": list(
            user.handling_fee_discount_records.order_by("pk").values_list(
                "date", "amount", "memo"
            )
        ),
        "trade_plans": list(
            user.trade_plans.order_by("pk").values_list(
                "security_id", "plan_type", "target_price", "target_quantity"
            )
        ),
        "favorites": list(
            user.favorites.order_by("pk").values_list("security_id", flat=True)
        ),
        "stock_memos": list(
            user.stock_memos.order_by("pk").values_list("security_id", "note")
        ),
    }


def _get_trade_record_logs(user: User) -> list[tuple[str, int, str]]:
    return list(
        DataChangeLog.objects.filter(
            user=user, subject=DataChangeLog.Subject.TRADE_RECORD
        )
        .order_by("revision")
        .values_list("subject_id", "revision", "operation")
    )


def _create_other_user_with_a_favorite() -> User:
    user = User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="someone-else",
        email="someone@example.com",
        username="someone",
    )
    Favorite.objects.create(owner=user, security_id="2330")
    return user


@pytest.fixture
def dev_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(env, "ENV", Env.DEV)


@pytest.mark.django_db
@pytest.mark.usefixtures("dev_env")
class TestSeed:
    def test_fills_every_list_past_its_first_pages(self) -> None:
        """
        Records, trade plans and handling fee discounts show 15 items, then 30, 60
        and 120, so each needs more than 60 to check loading more than once.
        """
        _create_market_data()

        _run_command("seed")

        user = get_dev_test_account()
        assert user is not None
        assert user.trade_records.count() + user.cash_dividend_records.count() > 60
        assert user.trade_plans.count() > 60
        assert user.handling_fee_discount_records.count() > 60
        assert user.cash_dividend_records.exists()
        assert user.favorites.count() == len(_SECURITY_ID_TO_PRICE)
        assert user.stock_memos.exists()

    def test_creates_the_test_account_with_its_trial(self) -> None:
        """Seeding works before anyone has signed in with 以測試帳號登入."""
        _create_market_data()

        _run_command("seed")

        user = get_dev_test_account()
        assert user is not None
        assert user.email == "test@local.taigu.tw"
        assert BillingProfile.objects.filter(user=user).exists()

    def test_never_sells_more_than_is_held(self) -> None:
        """The app's holdings and gains are wrong for a position that goes short."""
        _create_market_data()

        _run_command("seed")

        user = get_dev_test_account()
        security_id_to_held: dict[str, int] = defaultdict(int)
        for security_id, quantity in user.trade_records.order_by(
            "deal_time", "pk"
        ).values_list("security_id", "deal_quantity"):
            security_id_to_held[security_id] += quantity
            assert security_id_to_held[security_id] >= 0
        assert 0 in security_id_to_held.values()
        assert any(held > 0 for held in security_id_to_held.values())

    def test_charges_what_the_trade_editor_fills_in(self) -> None:
        """
        An edited record keeps its fee, so seeded fees must match the editor's, or
        editing one would show a different fee from the one the editor suggests.
        """
        _create_market_data()

        _run_command("seed")

        user = get_dev_test_account()
        for record in user.trade_records.select_related("security"):
            amount = int(
                (Decimal(str(record.deal_price)) * abs(record.deal_quantity)).quantize(
                    Decimal(1), ROUND_HALF_UP
                )
            )
            handling_fee = max(1, amount * 1425 // 1_000_000)
            tax_rate = 30 if record.security.security_type == SecurityType.STOCK else 10
            tax = amount * tax_rate // 10_000 if record.deal_quantity < 0 else 0
            assert record.handling_fee == handling_fee + tax

    def test_logs_each_trade_record_for_sync(self) -> None:
        """An open app fetches only the trade records logged after its revision."""
        _create_market_data()

        _run_command("seed")

        user = get_dev_test_account()
        logs = _get_trade_record_logs(user)
        assert [revision for _, revision, _ in logs] == list(range(1, len(logs) + 1))
        assert {subject_id for subject_id, _, _ in logs} == {
            str(pk) for pk in user.trade_records.values_list("pk", flat=True)
        }
        assert {operation for _, _, operation in logs} == {
            DataChangeLog.Operation.UPSERT
        }

    def test_rerun_replaces_the_data_with_the_same_set(self) -> None:
        """Rerunning gives a known state to check against, not a doubled one."""
        _create_market_data()
        _run_command("seed")
        user = get_dev_test_account()
        first_user_data = _get_user_data(user)
        first_trade_record_ids = {
            str(pk) for pk in user.trade_records.values_list("pk", flat=True)
        }

        _run_command("seed")

        assert _get_user_data(user) == first_user_data
        deleted_ids = {
            subject_id
            for subject_id, _, operation in _get_trade_record_logs(user)
            if operation == DataChangeLog.Operation.DELETE
        }
        assert deleted_ids == first_trade_record_ids

    @pytest.mark.parametrize(
        "market_data_gap",
        [{"skipped_security_id": "2454"}, {"unclassified_security_id": "2454"}],
    )
    def test_missing_market_data_changes_nothing(
        self, market_data_gap: dict[str, str]
    ) -> None:
        """A partly written set would pass for the fixed one while checking screens."""
        _create_market_data(**market_data_gap)
        user = get_or_create_dev_test_account()
        Favorite.objects.create(owner=user, security_id="2330")

        with pytest.raises(CommandError, match="2454"):
            _run_command("seed")

        assert list(user.favorites.values_list("security_id", flat=True)) == ["2330"]
        assert not user.trade_records.exists()


@pytest.mark.django_db
@pytest.mark.usefixtures("dev_env")
class TestClear:
    def test_deletes_the_user_data_and_keeps_the_account(self) -> None:
        _create_market_data()
        other_user = _create_other_user_with_a_favorite()
        _run_command("seed")
        user = get_dev_test_account()
        trade_record_ids = {
            str(pk) for pk in user.trade_records.values_list("pk", flat=True)
        }

        _run_command("clear")

        for model in (
            TradeRecord,
            CashDividendRecord,
            HandlingFeeDiscountRecord,
            TradePlan,
            Favorite,
            StockMemo,
        ):
            assert not model.objects.filter(owner=user).exists()
        assert BillingProfile.objects.filter(user=user).exists()
        assert other_user.favorites.count() == 1

        # An open app removes the deleted records at its next sync.
        deleted_ids = {
            subject_id
            for subject_id, _, operation in _get_trade_record_logs(user)
            if operation == DataChangeLog.Operation.DELETE
        }
        assert deleted_ids == trade_record_ids

    def test_does_not_create_the_test_account(self) -> None:
        output = _run_command("clear")

        assert get_dev_test_account() is None
        assert "nothing to clear" in output


@pytest.mark.django_db
class TestOutsideDev:
    @pytest.mark.parametrize("subcommand", ["seed", "clear"])
    def test_refuses(self, monkeypatch: pytest.MonkeyPatch, subcommand: str) -> None:
        """Prod has no test account, and must never get one or lose data to it."""
        monkeypatch.setattr(env, "ENV", Env.PROD)
        _create_market_data()

        with pytest.raises(CommandError, match="only in the dev environment"):
            _run_command(subcommand)

        assert get_dev_test_account() is None
