from typing import Any

from django.core.management.base import BaseCommand

from main.market.services.securities_history import update_securities_history


class Command(BaseCommand):
    def handle(self, *args: Any, **options: Any) -> None:
        update_securities_history()
