import json
from enum import Enum, auto
from http import HTTPStatus
from http.client import HTTPException, HTTPSConnection

from main.env import env

_TELEGRAM_HOST = "api.telegram.org"
_TELEGRAM_TIMEOUT_SECONDS = 5
_TELEGRAM_MESSAGE_MAX_LENGTH = 4096


class Kind(Enum):
    ERROR = auto()


class NotificationError(Exception):
    pass


def send(text: str, kind: Kind) -> None:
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
                    "message_thread_id": _get_topic_id(kind),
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
        raise NotificationError(type(e).__name__) from None
    finally:
        connection.close()
    if status != HTTPStatus.OK:
        raise NotificationError(f"HTTP {status}")


def _get_topic_id(kind: Kind) -> int | None:
    match kind:
        case Kind.ERROR:
            return env.TELEGRAM_ERROR_TOPIC_ID
