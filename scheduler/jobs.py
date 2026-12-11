import logging
import subprocess

from apscheduler.schedulers.base import BaseScheduler
from apscheduler.triggers.cron import CronTrigger

logger = logging.getLogger(__name__)

# Each job's name, its cron time and the api-server management command it runs.
# APScheduler 3's from_crontab reads day_of_week 0 as Monday, not Sunday as cron
# does, so write days by name.
_JOBS = (
    (
        "fetch_realtime_stock_info",
        "* 9-13 * * mon-fri",
        "fetch_and_store_realtime_stock_info",
    ),
    ("update_stock_history", "0 15 * * mon-fri", "update_all_stocks_history"),
    ("update_company_list", "30 22 * * *", "update_company_list"),
    ("update_material_facts", "0 * * * *", "update_material_facts"),
    ("cleanup_data_change_logs", "20 3 * * *", "cleanup_data_change_logs"),
    ("cleanup_expired_refresh_tokens", "30 3 * * *", "cleanup_expired_refresh_tokens"),
    ("reconcile_due_billing_profiles", "40 3 * * *", "reconcile_due_billing_profiles"),
)


def _run_management_command(command: str) -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", command],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in {command}: {e}")


def add_jobs(scheduler: BaseScheduler) -> None:
    """Adds every cron job to `scheduler`. The cron times are in the process's local
    time zone, which the `TZ` environment variable sets."""
    for name, crontab, command in _JOBS:
        scheduler.add_job(
            _run_management_command,
            CronTrigger.from_crontab(crontab),
            args=[command],
            name=name,
        )
