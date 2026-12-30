import json
import logging
import re
from dataclasses import dataclass
from http import HTTPStatus
from http.client import HTTPException, HTTPSConnection
from pathlib import Path
from threading import Thread
from time import monotonic
from traceback import walk_tb
from typing import NamedTuple

from main.env import Env, env

logger = logging.getLogger(__name__)

_API_HOST = "api.telegram.org"
_TIMEOUT_SECONDS = 5
_MESSAGE_MAX_LENGTH = 4096
_REPEAT_INTERVAL_SECONDS = 3600
_SOURCE_DIRECTORY = Path(__file__).resolve().parents[2]


def send_errors_to_telegram(
    source: logging.Logger, *, in_background: bool = True
) -> None:
    """
    Works only in prod, because tests and development log errors on purpose. See "把
    ERROR Log 送到 Telegram" in docs/specs/architecture/deployment.md.
    """
    if env.ENV == Env.PROD:
        source.addHandler(
            TelegramErrorHandler(
                env.TELEGRAM_BOT_TOKEN,
                env.TELEGRAM_CHAT_ID,
                in_background=in_background,
            )
        )


class _ErrorKey(NamedTuple):
    text: str
    exception_name: str | None
    location: str


@dataclass
class _LastNotification:
    sent_at: float
    repeat_count: int = 0


class TelegramErrorHandler(logging.Handler):
    def __init__(self, bot_token: str, chat_id: str, *, in_background: bool) -> None:
        super().__init__(logging.ERROR)
        self.addFilter(_should_notify)
        self._bot_token = bot_token
        self._chat_id = chat_id
        self._in_background = in_background
        self._key_to_last_notification: dict[_ErrorKey, _LastNotification] = {}

    def emit(self, record: logging.LogRecord) -> None:
        try:
            key = _make_error_key(record)
            now = monotonic()
            last = self._key_to_last_notification.get(key)
            if last and now - last.sent_at < _REPEAT_INTERVAL_SECONDS:
                last.repeat_count += 1
                return

            message = _make_message(record, key, last.repeat_count if last else 0)
            self._key_to_last_notification[key] = _LastNotification(now)
            if self._in_background:
                # Not a daemon, so that a command that logs an error and ends still
                # sends it.
                Thread(target=self._send, args=(key, message)).start()
            else:
                self._send(key, message)
        except Exception:  # noqa: BLE001
            self.handleError(record)

    def _send(self, key: _ErrorKey, message: str) -> None:
        try:
            status = self._post(message)
        except (OSError, HTTPException) as e:
            # Not the text, because that of InvalidURL holds the bot token.
            failure = type(e).__name__
        else:
            if status == HTTPStatus.OK:
                return
            failure = f"HTTP {status}"

        # Otherwise the same error would stay unsent for the next hour.
        with self.lock:
            self._key_to_last_notification.pop(key, None)
        logger.warning("Failed to send an error to Telegram: %s", failure)

    def _post(self, message: str) -> int:
        # Not requests, because urllib3 logs the path, which holds the bot token, at the
        # DEBUG level.
        connection = HTTPSConnection(_API_HOST, timeout=_TIMEOUT_SECONDS)
        try:
            connection.request(
                "POST",
                f"/bot{self._bot_token}/sendMessage",
                json.dumps(
                    {
                        "chat_id": self._chat_id,
                        "text": message[:_MESSAGE_MAX_LENGTH],
                        # Telegram takes a file name such as views.py for a link.
                        "link_preview_options": {"is_disabled": True},
                    }
                ),
                {"Content-Type": "application/json"},
            )
            return connection.getresponse().status
        finally:
            connection.close()


def _should_notify(record: logging.LogRecord) -> bool:
    # Anyone can cause these, for example with a wrong Host header.
    if record.name.startswith("django.security"):
        return False
    # Gunicorn's master logs that it stops a worker that hangs, and the worker then logs
    # the SystemExit that ends it. Each new worker that hangs is a new process, so
    # nothing would limit how often these are sent.
    if record.exc_info and record.exc_info[0] is SystemExit:
        return False
    # Without an exception, it is a 5xx that a view returned on purpose, after the view
    # logged the cause at the level it deserves.
    return record.name != "django.request" or bool(record.exc_info)


def _make_error_key(record: logging.LogRecord) -> _ErrorKey:
    exception_type, _, traceback = record.exc_info or (None, None, None)
    location = (record.pathname, record.lineno)
    if traceback:
        frames = [
            (frame.f_code.co_filename, line) for frame, line in walk_tb(traceback)
        ]
        own_frames = [
            frame
            for frame in frames
            if Path(frame[0]).is_relative_to(_SOURCE_DIRECTORY)
        ]
        location = (own_frames or frames)[-1]
    path, line = location
    return _ErrorKey(
        text=_make_text(record),
        exception_name=exception_type.__name__ if exception_type else None,
        location=f"{path.removeprefix(f'{_SOURCE_DIRECTORY}/')}:{line}",
    )


def _make_text(record: logging.LogRecord) -> str:
    """Leaves out every value, because it can hold a user's data."""
    # Without the route, because an outage of Redis raises the same exception at the
    # same place on almost every route.
    if hasattr(record, "request"):
        return "Unhandled exception"
    if getattr(record, "is_safe_to_send", False):
        return record.getMessage()
    # Gunicorn logs some exceptions as the message itself, and writes the worker's pid
    # into others, which would make the same error of each worker look like a new one.
    if not isinstance(record.msg, str):
        return type(record.msg).__name__
    return re.sub(r"\d+", "N", record.msg)


def _make_message(record: logging.LogRecord, key: _ErrorKey, repeat_count: int) -> str:
    lines = [f"{record.levelname} {record.name}", key.text]
    if (request := getattr(record, "request", None)) is not None:
        # Not the path, because it can hold a user's data.
        route = request.resolver_match.route if request.resolver_match else "?"
        lines.append(f"In {request.method} /{route}")
    if key.exception_name:
        lines.append(f"{key.exception_name} at {key.location}")
    else:
        lines.append(f"At {key.location}")
    if repeat_count:
        lines.append(f"Repeated {repeat_count} times since the last notification")
    return "\n".join(lines)
