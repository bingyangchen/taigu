from datetime import timedelta
from typing import Any

from django.core.management.base import BaseCommand, CommandParser
from django.db.models import OuterRef, Subquery
from django.utils import timezone

from main.core.models import DataChangeLog


class Command(BaseCommand):
    help = "Delete data change logs older than the retention window."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--days", type=int, default=90)

    def handle(self, *args: Any, **options: Any) -> None:
        cutoff = timezone.now() - timedelta(days=options["days"])

        # Keep the newest row per (user, subject) even past the cutoff: the next
        # revision is numbered from it, and a client synced up to it gets an empty
        # delta instead of a full snapshot.
        latest_log_ids = (
            DataChangeLog.objects.filter(
                user=OuterRef("user"), subject=OuterRef("subject")
            )
            .order_by("-revision")
            .values("id")[:1]
        )
        deleted_count, _ = (
            DataChangeLog.objects.filter(created_at__lt=cutoff)
            .exclude(id__in=Subquery(latest_log_ids))
            .delete()
        )
        self.stdout.write(f"Deleted {deleted_count} data change logs.")
