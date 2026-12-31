import json
from http.client import InvalidURL
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from main.core import notification

_BOT_TOKEN = "12345:bot-token"  # noqa: S105
_CHAT_ID = "67890"
_ERROR_TOPIC_ID = 42


@pytest.fixture
def connection(monkeypatch: pytest.MonkeyPatch) -> Mock:
    connection = Mock()
    connection.getresponse.return_value.status = 200
    monkeypatch.setattr(notification, "HTTPSConnection", Mock(return_value=connection))
    monkeypatch.setattr(
        notification,
        "env",
        SimpleNamespace(
            TELEGRAM_BOT_TOKEN=_BOT_TOKEN,
            TELEGRAM_CHAT_ID=_CHAT_ID,
            TELEGRAM_ERROR_TOPIC_ID=_ERROR_TOPIC_ID,
        ),
    )
    return connection


def test_sends_the_text_to_the_topic_of_its_kind(connection: Mock) -> None:
    notification.send("Failed", notification.Kind.ERROR)

    method, url, body, _headers = connection.request.call_args.args
    assert (method, url) == ("POST", f"/bot{_BOT_TOKEN}/sendMessage")
    assert (
        json.loads(body).items()
        >= {
            "chat_id": _CHAT_ID,
            "message_thread_id": _ERROR_TOPIC_ID,
            "text": "Failed",
        }.items()
    )


def test_cuts_a_text_that_telegram_would_reject(connection: Mock) -> None:
    notification.send("a" * 4097, notification.Kind.ERROR)

    assert len(json.loads(connection.request.call_args.args[2])["text"]) == 4096


@pytest.mark.parametrize(
    ("status", "error", "failure"),
    [
        (401, None, "HTTP 401"),
        (200, TimeoutError("timed out"), "TimeoutError"),
        (200, InvalidURL(f"/bot{_BOT_TOKEN}/sendMessage"), "InvalidURL"),
    ],
)
def test_a_failure_raises_an_error_without_the_bot_token(
    connection: Mock, status: int, error: Exception | None, failure: str
) -> None:
    connection.request.side_effect = error
    connection.getresponse.return_value.status = status

    with pytest.raises(notification.NotificationError) as raised:
        notification.send("Failed", notification.Kind.ERROR)

    assert str(raised.value) == failure
    connection.close.assert_called_once()
