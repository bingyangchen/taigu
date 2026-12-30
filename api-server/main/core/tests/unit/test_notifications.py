import json
from http.client import InvalidURL
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from main.core import notifications

_BOT_TOKEN = "12345:bot-token"  # noqa: S105
_CHAT_ID = "67890"


@pytest.fixture
def connection(monkeypatch: pytest.MonkeyPatch) -> Mock:
    connection = Mock()
    connection.getresponse.return_value.status = 200
    monkeypatch.setattr(notifications, "HTTPSConnection", Mock(return_value=connection))
    monkeypatch.setattr(
        notifications,
        "env",
        SimpleNamespace(TELEGRAM_BOT_TOKEN=_BOT_TOKEN, TELEGRAM_CHAT_ID=_CHAT_ID),
    )
    return connection


def test_sends_the_text_to_the_chat(connection: Mock) -> None:
    notifications.send("Deployed")

    method, url, body, _headers = connection.request.call_args.args
    assert (method, url) == ("POST", f"/bot{_BOT_TOKEN}/sendMessage")
    assert json.loads(body).items() >= {"chat_id": _CHAT_ID, "text": "Deployed"}.items()


def test_cuts_a_text_that_telegram_would_reject(connection: Mock) -> None:
    notifications.send("a" * 4097)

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

    with pytest.raises(notifications.NotificationError) as raised:
        notifications.send("Deployed")

    assert str(raised.value) == failure
    connection.close.assert_called_once()
