import logging
import os
import signal
import sys
import threading
from datetime import datetime
from zoneinfo import ZoneInfo

from apscheduler.executors.pool import ThreadPoolExecutor
from apscheduler.jobstores.memory import MemoryJobStore
from apscheduler.schedulers.background import BackgroundScheduler
from jobs import add_jobs, stop_long_running_commands

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

scheduler = None
shutdown_event = threading.Event()


def cleanup_threads(signum, frame) -> None:  # noqa: ANN001
    logger.info("Shutting down gracefully...")
    shutdown_event.set()
    stop_long_running_commands()
    if scheduler:
        scheduler.shutdown(wait=True)
    sys.exit(0)


if __name__ == "__main__":
    signal.signal(signal.SIGINT, cleanup_threads)
    signal.signal(signal.SIGTERM, cleanup_threads)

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

    try:
        scheduler.start()
        logger.info("Scheduler started successfully")
        while not shutdown_event.is_set():
            shutdown_event.wait(1)
    except (KeyboardInterrupt, SystemExit):
        cleanup_threads(None, None)
    except Exception as e:
        logger.error(f"Error in main thread: {e}")
        cleanup_threads(None, None)
