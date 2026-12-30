import logging
import subprocess
from datetime import datetime
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

import pytest
from apscheduler.events import EVENT_JOB_MAX_INSTANCES, EVENT_JOB_MISSED, JobEvent
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.base import BaseTrigger
from jobs import (
    _COMMAND_TIMEOUT_SECONDS,
    _LongRunningCommand,
    _run_management_command,
    add_jobs,
)

_TAIPEI = ZoneInfo("Asia/Taipei")


def _get_trigger(job_name: str) -> BaseTrigger:
    scheduler = BackgroundScheduler()
    add_jobs(scheduler)
    return next(job.trigger for job in scheduler.get_jobs() if job.name == job_name)


def test_checks_the_realtime_quote_command_every_minute_until_13_59() -> None:
    trigger = _get_trigger("fetch_realtime_quotes")
    # The cron times are in the process's zone, which the image's TZ sets.
    assert str(trigger.timezone) == "Asia/Taipei"
    # A Wednesday.
    now = datetime(2026, 12, 9, 13, 56, 30, tzinfo=_TAIPEI)

    fire_times = []
    previous_fire_time = None
    for _ in range(4):
        previous_fire_time = trigger.get_next_fire_time(previous_fire_time, now)
        fire_times.append(previous_fire_time)
        now = previous_fire_time

    assert fire_times == [
        datetime(2026, 12, 9, 13, 57, tzinfo=_TAIPEI),
        datetime(2026, 12, 9, 13, 58, tzinfo=_TAIPEI),
        datetime(2026, 12, 9, 13, 59, tzinfo=_TAIPEI),
        datetime(2026, 12, 10, 9, 0, tzinfo=_TAIPEI),
    ]


@patch("jobs.subprocess.run")
def test_logs_the_exit_code_of_a_command_that_fails(
    run: Mock, caplog: pytest.LogCaptureFixture
) -> None:
    run.side_effect = subprocess.CalledProcessError(1, "python")

    _run_management_command("update_securities")

    assert caplog.record_tuples == [
        ("jobs.update_securities", logging.ERROR, "Exited with code 1")
    ]


@patch("jobs.subprocess.run")
def test_logs_a_command_killed_for_running_too_long(
    run: Mock, caplog: pytest.LogCaptureFixture
) -> None:
    run.side_effect = subprocess.TimeoutExpired("python", _COMMAND_TIMEOUT_SECONDS)

    _run_management_command("update_securities")

    assert run.call_args.kwargs["timeout"] == _COMMAND_TIMEOUT_SECONDS
    assert caplog.record_tuples == [
        ("jobs.update_securities", logging.ERROR, "Killed after running for 7200 s")
    ]


@pytest.mark.parametrize("code", [EVENT_JOB_MISSED, EVENT_JOB_MAX_INSTANCES])
@pytest.mark.parametrize(
    ("job_id", "errors"),
    [
        ("update_securities", [("jobs.update_securities", "Skipped a run")]),
        # It is checked again a minute later.
        ("fetch_realtime_quotes", []),
    ],
)
def test_logs_a_skipped_run(
    caplog: pytest.LogCaptureFixture,
    code: int,
    job_id: str,
    errors: list[tuple[str, str]],
) -> None:
    scheduler = BackgroundScheduler()
    add_jobs(scheduler)

    scheduler._dispatch_event(JobEvent(code, job_id, "default"))

    assert [
        (record.name, record.getMessage())
        for record in caplog.records
        if record.levelno == logging.ERROR
    ] == errors


def _make_process(return_code: int | None) -> Mock:
    process = Mock()
    process.poll.return_value = return_code
    return process


@patch("jobs.subprocess.Popen")
def test_starts_the_command_only_when_it_is_not_running(popen: Mock) -> None:
    command = _LongRunningCommand("fetch_and_store_realtime_quotes")
    popen.return_value = _make_process(return_code=None)

    command.ensure_running()
    command.ensure_running()

    popen.assert_called_once_with(
        ["python", "manage.py", "fetch_and_store_realtime_quotes"]
    )


@patch("jobs.subprocess.Popen")
def test_starts_the_command_again_after_it_ends(popen: Mock) -> None:
    command = _LongRunningCommand("fetch_and_store_realtime_quotes")
    popen.side_effect = [_make_process(return_code=1), _make_process(None)]

    command.ensure_running()
    command.ensure_running()

    assert popen.call_count == 2


@patch("jobs.subprocess.Popen")
def test_stop_ends_the_command_and_keeps_it_from_starting_again(popen: Mock) -> None:
    command = _LongRunningCommand("fetch_and_store_realtime_quotes")
    process = _make_process(return_code=None)
    popen.return_value = process
    command.ensure_running()

    command.stop()
    command.ensure_running()

    process.terminate.assert_called_once_with()
    process.kill.assert_not_called()
    popen.assert_called_once()


@patch("jobs.subprocess.Popen")
def test_stop_kills_the_command_when_it_does_not_end(popen: Mock) -> None:
    command = _LongRunningCommand("fetch_and_store_realtime_quotes")
    process = _make_process(return_code=None)
    process.wait.side_effect = [subprocess.TimeoutExpired("python", 5), 0]
    popen.return_value = process
    command.ensure_running()

    command.stop()

    process.kill.assert_called_once_with()
