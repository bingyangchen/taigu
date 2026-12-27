from django.conf import settings
from django.db import models


class Platform(models.TextChoices):
    WEB = "web", "Web"
    PWA = "pwa", "PWA"


class DailyActivity(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="daily_activities",
        db_index=False,
    )
    date = models.DateField()
    # Null only in rows up to 2026-10-25 (architecture/data-model.md「使用紀錄」).
    platform = models.CharField(max_length=8, choices=Platform.choices, null=True)

    class Meta:
        db_table = "daily_activity"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "date", "platform"],
                name="unique_user_date_platform",
                nulls_distinct=False,
            )
        ]
        indexes = [models.Index(fields=["date"], name="daily_activity_date_idx")]

    def __str__(self) -> str:
        return f"{self.user_id}_{self.date}_{self.platform}"
