import logging
import subprocess
from threading import Lock

from apscheduler.events import EVENT_JOB_MAX_INSTANCES, EVENT_JOB_MISSED, JobEvent
from apscheduler.schedulers.base import BaseScheduler
from apscheduler.triggers.cron import CronTrigger

logger = logging.getLogger(__name__)

_STOP_TIMEOUT_SECONDS = 5
# update_securities takes the longest, over an hour, when the security table is empty:
# it waits 1.5 seconds after fetching the business of each of about 2,400 securities.
_COMMAND_TIMEOUT_SECONDS = 2 * 60 * 60
# Without it, main/core/telegram.py leaves the values out of the notification.
_SAFE_TO_SEND = {"is_safe_to_send": True}


def _run_management_command(command: str) -> None:
    try:
        subprocess.run(  # noqa: S603
            ["python", "manage.py", command],  # noqa: S607
            check=True,
            timeout=_COMMAND_TIMEOUT_SECONDS,
        )
    except subprocess.CalledProcessError as error:
        _log_failure(command, error.returncode)
    except subprocess.TimeoutExpired:
        logger.error(
            "%s was killed after running for %d s",
            command,
            _COMMAND_TIMEOUT_SECONDS,
            extra=_SAFE_TO_SEND,
        )


def _log_failure(command: str, return_code: int) -> None:
    logger.error("%s exited with code %d", command, return_code, extra=_SAFE_TO_SEND)


def _log_skipped_run(event: JobEvent) -> None:
    # The next check of a long-running command is only a minute away.
    if event.job_id in _JOB_NAMES:
        logger.error("Skipped a run of %s", event.job_id, extra=_SAFE_TO_SEND)


class _LongRunningCommand:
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
                    _log_failure(self._command, return_code)
            self._process = subprocess.Popen(  # noqa: S603
                ["python", "manage.py", self._command]  # noqa: S607
            )

    def stop(self) -> None:
        with self._lock:
            # The scheduler may still run `ensure_running` before it shuts down.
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
# does, so write days by name in both lists below.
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
_JOB_NAMES = frozenset(name for name, _, _ in _JOBS)


def add_jobs(scheduler: BaseScheduler) -> None:
    """
    The cron times are in the process's local time zone, which the `TZ`
    environment variable sets.
    """
    for name, crontab, command in _JOBS:
        scheduler.add_job(
            _run_management_command,
            CronTrigger.from_crontab(crontab),
            args=[command],
            id=name,
            name=name,
        )
    for name, crontab, long_running_command in _LONG_RUNNING_JOBS:
        scheduler.add_job(
            long_running_command.ensure_running,
            CronTrigger.from_crontab(crontab),
            id=name,
            name=name,
        )
    scheduler.add_listener(_log_skipped_run, EVENT_JOB_MISSED | EVENT_JOB_MAX_INSTANCES)


def stop_long_running_commands() -> None:
    for _, _, long_running_command in _LONG_RUNNING_JOBS:
        long_running_command.stop()
