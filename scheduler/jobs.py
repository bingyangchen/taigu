import logging
import subprocess

from apscheduler.schedulers.base import BaseScheduler
from apscheduler.triggers.cron import CronTrigger

logger = logging.getLogger(__name__)


def fetch_and_store_realtime_stock_info() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "fetch_and_store_realtime_stock_info"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in fetch_and_store_realtime_stock_info: {e}")


def update_all_stocks_history() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "update_all_stocks_history"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in update_all_stocks_history: {e}")


def update_company_list() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "update_company_list"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in update_company_list: {e}")


def update_material_facts() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "update_material_facts"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in update_material_facts: {e}")


def cleanup_data_change_logs() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "cleanup_data_change_logs"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in cleanup_data_change_logs: {e}")


def cleanup_expired_refresh_tokens() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "cleanup_expired_refresh_tokens"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in cleanup_expired_refresh_tokens: {e}")


def reconcile_due_billing_profiles() -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", "reconcile_due_billing_profiles"],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in reconcile_due_billing_profiles: {e}")


def add_jobs(scheduler: BaseScheduler) -> None:
    """Adds every cron job to `scheduler`. The cron times are in the process's local
    time zone, which the `TZ` environment variable sets."""
    # APScheduler 3's from_crontab reads day_of_week 0 as Monday, not Sunday as cron
    # does, so write days by name.
    scheduler.add_job(
        fetch_and_store_realtime_stock_info,
        CronTrigger.from_crontab("* 9-13 * * mon-fri"),
        name="fetch_realtime_stock_info",
    )
    scheduler.add_job(
        update_all_stocks_history,
        CronTrigger.from_crontab("0 15 * * mon-fri"),
        name="update_stock_history",
    )
    scheduler.add_job(
        update_company_list,
        CronTrigger.from_crontab("30 22 * * *"),
        name="update_company_list",
    )
    scheduler.add_job(
        update_material_facts,
        CronTrigger.from_crontab("0 * * * *"),
        name="update_material_facts",
    )
    scheduler.add_job(
        cleanup_data_change_logs,
        CronTrigger.from_crontab("20 3 * * *"),
        name="cleanup_data_change_logs",
    )
    scheduler.add_job(
        cleanup_expired_refresh_tokens,
        CronTrigger.from_crontab("30 3 * * *"),
        name="cleanup_expired_refresh_tokens",
    )
    scheduler.add_job(
        reconcile_due_billing_profiles,
        CronTrigger.from_crontab("40 3 * * *"),
        name="reconcile_due_billing_profiles",
    )
