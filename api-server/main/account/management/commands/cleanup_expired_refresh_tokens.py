from typing import Any

from django.core.management.base import BaseCommand

from main.account.services.tokens import delete_expired_refresh_tokens


class Command(BaseCommand):
    help = "Delete expired refresh tokens."

    def handle(self, *args: Any, **options: Any) -> None:
        deleted_count = delete_expired_refresh_tokens()
        self.stdout.write(f"Deleted {deleted_count} expired refresh tokens.")
