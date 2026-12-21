from typing import Any

from django.core.management.base import BaseCommand

from main.market.services.securities import update_securities


class Command(BaseCommand):
    help = "Update the security table from the TWSE listed and OTC lists."

    def handle(self, *args: Any, **options: Any) -> None:
        update_securities()
