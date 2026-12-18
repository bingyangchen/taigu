from django.core.management.base import BaseCommand

from main.market.services.securities_history import update_securities_history


class Command(BaseCommand):
    def handle(self, *args, **options) -> None:  # noqa: ANN002, ANN003
        update_securities_history()
