import logging
import os
import signal
import threading
from datetime import datetime
from zoneinfo import ZoneInfo

from apscheduler.executors.pool import ThreadPoolExecutor
from apscheduler.jobstores.memory import MemoryJobStore
from apscheduler.schedulers.background import BackgroundScheduler
from jobs import add_jobs, stop_long_running_commands

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

shutdown_event = threading.Event()


def request_shutdown(signum, frame) -> None:  # noqa: ANN001
    shutdown_event.set()


if __name__ == "__main__":
    signal.signal(signal.SIGINT, request_shutdown)
    signal.signal(signal.SIGTERM, request_shutdown)

    timezone = os.environ.get("TZ")
    if timezone is None:
        raise ValueError("TZ environment variable is not set")
    logger.info(f"Timezone: {timezone}")
    logger.info(f"Current time: {datetime.now()}")

    jobstores = {"default": MemoryJobStore()}
    executors = {"default": ThreadPoolExecutor(20)}
    job_defaults = {"coalesce": True, "max_instances": 1, "misfire_grace_time": 30}
    scheduler = BackgroundScheduler(
        jobstores=jobstores,
        executors=executors,
        job_defaults=job_defaults,
        timezone=ZoneInfo(timezone),
    )
    add_jobs(scheduler)

    scheduler.start()
    logger.info("Scheduler started successfully")
    try:
        while not shutdown_event.is_set():
            shutdown_event.wait(1)
    finally:
        logger.info("Shutting down gracefully...")
        stop_long_running_commands()
        scheduler.shutdown(wait=True)
