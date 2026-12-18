import logging
import subprocess
from threading import Lock

from apscheduler.schedulers.base import BaseScheduler
from apscheduler.triggers.cron import CronTrigger

logger = logging.getLogger(__name__)

_STOP_TIMEOUT_SECONDS = 5


def _run_management_command(command: str) -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", command],  # noqa: S607
            check=True,
        )
    except Exception as e:
        logger.error(f"Error in {command}: {e}")


class _LongRunningCommand:
    """A management command that keeps running until it ends on its own. Its job
    only starts it when it is not running, so the job ends at once."""

    def __init__(self, command: str) -> None:
        self._command = command
        self._lock = Lock()
        self._process: subprocess.Popen | None = None
        self._is_stopped = False

    def ensure_running(self) -> None:
        with self._lock:
            if self._is_stopped:
                return
            if self._process is not None:
                return_code = self._process.poll()
                if return_code is None:
                    return
                if return_code != 0:
                    logger.error(f"{self._command} exited with code {return_code}")
            self._process = subprocess.Popen(  # noqa: S603
                ["python", "manage.py", self._command]  # noqa: S607
            )

    def stop(self) -> None:
        """Ends the command and keeps `ensure_running` from starting it again."""
        with self._lock:
            self._is_stopped = True
            if self._process is None or self._process.poll() is not None:
                return
            self._process.terminate()
            try:
                self._process.wait(timeout=_STOP_TIMEOUT_SECONDS)
            except subprocess.TimeoutExpired:
                self._process.kill()
                self._process.wait()


# APScheduler 3's from_crontab reads day_of_week 0 as Monday, not Sunday as cron
# does, so write days by name.

# Each is checked every minute in its hours and started when it is not running.
_LONG_RUNNING_JOBS = (
    (
        "fetch_realtime_quotes",
        "* 9-13 * * mon-fri",
        _LongRunningCommand("fetch_and_store_realtime_quotes"),
    ),
)

_JOBS = (
    ("update_securities_history", "0 15 * * mon-fri", "update_securities_history"),
    ("update_securities", "30 22 * * *", "update_securities"),
    ("update_material_facts", "0 * * * *", "update_material_facts"),
    ("cleanup_data_change_logs", "20 3 * * *", "cleanup_data_change_logs"),
    ("cleanup_expired_refresh_tokens", "30 3 * * *", "cleanup_expired_refresh_tokens"),
    ("reconcile_due_billing_profiles", "40 3 * * *", "reconcile_due_billing_profiles"),
)


def add_jobs(scheduler: BaseScheduler) -> None:
    """The cron times are in the process's local time zone, which the `TZ`
    environment variable sets."""
    for name, crontab, command in _JOBS:
        scheduler.add_job(
            _run_management_command,
            CronTrigger.from_crontab(crontab),
            args=[command],
            name=name,
        )
    for name, crontab, long_running_command in _LONG_RUNNING_JOBS:
        scheduler.add_job(
            long_running_command.ensure_running,
            CronTrigger.from_crontab(crontab),
            name=name,
        )


def stop_long_running_commands() -> None:
    for _, _, long_running_command in _LONG_RUNNING_JOBS:
        long_running_command.stop()
