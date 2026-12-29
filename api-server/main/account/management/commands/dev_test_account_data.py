from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser

from main.account.services.dev_test_account import (
    get_dev_test_account,
    get_or_create_dev_test_account,
)
from main.account.services.dev_test_account_data import (
    MissingMarketDataError,
    clear_dev_test_account_data,
    seed_dev_test_account_data,
)
from main.env import Env, env


class Command(BaseCommand):
    help = "Fill the dev test account with a fixed set of user data, or clear it."

    def add_arguments(self, parser: CommandParser) -> None:
        subparsers = parser.add_subparsers(dest="subcommand", required=True)
        subparsers.add_parser(
            "seed", help="Replace the test account's user data with the fixed set."
        )
        subparsers.add_parser(
            "clear",
            help="Delete the test account's user data, keeping the account and plan.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if env.ENV != Env.DEV:
            raise CommandError("The test account exists only in the dev environment.")
        match options["subcommand"]:
            case "seed":
                self._seed()
            case "clear":
                self._clear()

    def _seed(self) -> None:
        user = get_or_create_dev_test_account()
        try:
            seed_dev_test_account_data(user)
        except MissingMarketDataError as error:
            raise CommandError(
                f"{error} Run update_securities, backfill_security_types and "
                "correct_securities_history --since {the date 365 days ago} first."
            ) from error
        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded the test account: {user.trade_records.count()} trade "
                f"records, {user.cash_dividend_records.count()} cash dividends, "
                f"{user.handling_fee_discount_records.count()} handling fee "
                f"discounts, {user.trade_plans.count()} trade plans, "
                f"{user.favorites.count()} favorites and "
                f"{user.stock_memos.count()} stock memos."
            )
        )

    def _clear(self) -> None:
        if (user := get_dev_test_account()) is None:
            self.stdout.write("The test account does not exist yet; nothing to clear.")
            return
        clear_dev_test_account_data(user)
        self.stdout.write(self.style.SUCCESS("Cleared the test account's user data."))
