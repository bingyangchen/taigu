import logging
import os

from gunicorn.arbiter import Arbiter
from main.core.error_notifications import enable_error_notifications

is_dev = os.environ.get("ENV") == "dev"

wsgi_app = "main.wsgi"
workers = 3 if is_dev else (os.cpu_count() or 1) * 2 + 1
bind = "0.0.0.0:8000"
reload = is_dev
reload_extra_files = []


def on_starting(server: Arbiter) -> None:
    # Gunicorn's log does not reach the root logger. The master forks a new worker right
    # after it logs that one died, and a fork while another thread runs can leave a lock
    # held forever in the worker, so the master sends without a thread.
    enable_error_notifications(logging.getLogger("gunicorn.error"), in_background=False)
