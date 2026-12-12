from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.base import BaseTrigger
from jobs import add_jobs

_TAIPEI = ZoneInfo("Asia/Taipei")


def _get_trigger(job_name: str) -> BaseTrigger:
    scheduler = BackgroundScheduler()
    add_jobs(scheduler)
    return next(job.trigger for job in scheduler.get_jobs() if job.name == job_name)


@pytest.mark.scenario("MKT-R1.1")
def test_fetches_quotes_every_minute_until_13_59() -> None:
    trigger = _get_trigger("fetch_realtime_stock_info")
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
        # The next fetch after 13:59 is the next weekday's first.
        datetime(2026, 12, 10, 9, 0, tzinfo=_TAIPEI),
    ]
