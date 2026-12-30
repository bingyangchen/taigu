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

_REPEAT_INTERVAL_SECONDS = 3600
_SOURCE_DIRECTORY = Path(__file__).resolve().parents[2]
_TELEGRAM_HOST = "api.telegram.org"
_TELEGRAM_TIMEOUT_SECONDS = 5
_TELEGRAM_MESSAGE_MAX_LENGTH = 4096


def enable_error_notifications(
    source: logging.Logger, *, in_background: bool = True
) -> None:
    """
    Works only in prod, because tests and development log errors on purpose. See
    docs/specs/architecture/logging.md.
    """
    if env.ENV == Env.PROD:
        source.addHandler(ErrorNotificationHandler(in_background=in_background))


class _ErrorKey(NamedTuple):
    logger_name: str
    message: str
    exception_name: str | None
    location: str


@dataclass
class _LastNotification:
    sent_at: float
    repeat_count: int = 0


class _SendError(Exception):
    pass


class ErrorNotificationHandler(logging.Handler):
    def __init__(self, *, in_background: bool) -> None:
        super().__init__(logging.ERROR)
        self.addFilter(_should_notify)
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

            text = _make_notification(record, last.repeat_count if last else 0)
            self._key_to_last_notification[key] = _LastNotification(now)
            if self._in_background:
                # Not a daemon, so that a command that logs an error and ends still
                # sends it.
                Thread(target=self._send, args=(key, text)).start()
            else:
                self._send(key, text)
        except Exception:  # noqa: BLE001
            self.handleError(record)

    def _send(self, key: _ErrorKey, text: str) -> None:
        try:
            _send_to_telegram(text)
        except _SendError as e:
            # Otherwise the same error would stay unsent for the next hour.
            with self.lock:
                self._key_to_last_notification.pop(key, None)
            logger.warning("Failed to send an error notification: %s", e)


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
    return _ErrorKey(
        record.name,
        # Gunicorn writes the worker's pid into the message, which would make the same
        # error of each worker look like a new one.
        re.sub(r"\d+", "", _get_message(record)),
        _get_exception_name(record),
        _get_location(record),
    )


def _make_notification(record: logging.LogRecord, repeat_count: int) -> str:
    message = _get_message(record)
    if (request := getattr(record, "request", None)) is not None:
        # The route, because the path can hold a user's data.
        route = request.resolver_match.route if request.resolver_match else "?"
        message = f"Unhandled exception in {request.method} /{route}"
    exception_name = _get_exception_name(record)
    lines = [
        f"{record.levelname} {record.name}",
        message,
        f"{exception_name or 'Logged'} at {_get_location(record)}",
    ]
    if repeat_count:
        lines.append(f"Repeated {repeat_count} times since the last notification")
    return "\n".join(lines)


def _get_message(record: logging.LogRecord) -> str:
    """Leaves out the arguments, because they can hold a user's data."""
    # Gunicorn logs some exceptions as the message itself.
    return record.msg if isinstance(record.msg, str) else type(record.msg).__name__


def _get_exception_name(record: logging.LogRecord) -> str | None:
    exception_type = record.exc_info[0] if record.exc_info else None
    return exception_type.__name__ if exception_type else None


def _get_location(record: logging.LogRecord) -> str:
    path, line = record.pathname, record.lineno
    if record.exc_info and record.exc_info[2]:
        frames = [
            (frame.f_code.co_filename, line)
            for frame, line in walk_tb(record.exc_info[2])
        ]
        own_frames = [
            frame
            for frame in frames
            if Path(frame[0]).is_relative_to(_SOURCE_DIRECTORY)
        ]
        path, line = (own_frames or frames)[-1]
    return f"{path.removeprefix(f'{_SOURCE_DIRECTORY}/')}:{line}"


def _send_to_telegram(text: str) -> None:
    # Not requests, because urllib3 logs the path, which holds the bot token, at the
    # DEBUG level.
    connection = HTTPSConnection(_TELEGRAM_HOST, timeout=_TELEGRAM_TIMEOUT_SECONDS)
    try:
        connection.request(
            "POST",
            f"/bot{env.TELEGRAM_BOT_TOKEN}/sendMessage",
            json.dumps(
                {
                    "chat_id": env.TELEGRAM_CHAT_ID,
                    "text": text[:_TELEGRAM_MESSAGE_MAX_LENGTH],
                    # Telegram takes a file name such as views.py for a link.
                    "link_preview_options": {"is_disabled": True},
                }
            ),
            {"Content-Type": "application/json"},
        )
        status = connection.getresponse().status
    except (OSError, HTTPException) as e:
        # Not the text, because that of InvalidURL holds the bot token.
        raise _SendError(type(e).__name__) from None
    finally:
        connection.close()
    if status != HTTPStatus.OK:
        raise _SendError(f"HTTP {status}")
