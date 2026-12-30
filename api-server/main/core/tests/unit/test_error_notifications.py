import json
import logging
import sys
from collections.abc import Iterator
from threading import Event, Thread, current_thread
from unittest.mock import Mock

import pytest
from django.http import HttpRequest, HttpResponse
from django.test import Client
from django.urls import path

from main.core import error_notifications, notifications
from main.core.error_notifications import (
    ErrorNotificationHandler,
    enable_error_notifications,
)
from main.env import Env

_logger = logging.getLogger("error_notifications_test")


@pytest.fixture
def sent_texts(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    texts: list[str] = []
    monkeypatch.setattr(notifications, "send", texts.append)
    return texts


@pytest.fixture(autouse=True)
def handler(sent_texts: list[str]) -> Iterator[None]:
    handler = ErrorNotificationHandler(in_background=False)
    root = logging.getLogger()
    root.addHandler(handler)
    yield
    root.removeHandler(handler)


def _view_that_raises(request: HttpRequest, name: str) -> HttpResponse:
    raise LookupError(f"{name} is missing")


def _view_that_returns_502(request: HttpRequest) -> HttpResponse:
    return HttpResponse(status=502)


urlpatterns = [
    path("raises/<str:name>/", _view_that_raises),
    path("raises-too/<str:name>/", _view_that_raises),
    path("returns-502/", _view_that_returns_502),
]


def _raise_and_log(error: Exception) -> None:
    try:
        raise error
    except type(error):
        _logger.exception("Failed to save the record of %s", "Alice")


class TestErrorNotificationHandler:
    def test_sends_the_message_and_the_place_without_the_values(
        self, sent_texts: list[str]
    ) -> None:
        _logger.error("Failed to save the record of %s", "Alice")

        [text] = sent_texts
        first, message, place = text.splitlines()
        assert first == "ERROR error_notifications_test"
        assert message == "Failed to save the record of %s"
        assert place.startswith(
            "Logged at main/core/tests/unit/test_error_notifications.py:"
        )

    def test_sends_the_exception_class_without_its_text(
        self, sent_texts: list[str]
    ) -> None:
        _raise_and_log(ValueError("Alice's record is invalid"))

        [text] = sent_texts
        assert "ValueError at main/core/tests/unit/test_error_notifications.py:" in text
        assert "Alice" not in text

    def test_points_to_our_code_when_a_library_raises(
        self, sent_texts: list[str]
    ) -> None:
        try:
            json.loads("not JSON")
        except json.JSONDecodeError:
            _logger.exception("Failed to parse the answer")

        [text] = sent_texts
        assert (
            "JSONDecodeError at main/core/tests/unit/test_error_notifications.py:"
            in text
        )

    def test_an_exception_as_the_message_is_sent_as_its_class(
        self, sent_texts: list[str]
    ) -> None:
        _logger.error(ValueError("Alice's record is invalid"))

        [text] = sent_texts
        assert text.splitlines()[1] == "ValueError"

    def test_the_same_message_of_another_logger_is_another_error(
        self, sent_texts: list[str]
    ) -> None:
        """The scheduler has a logger for each job, but one place that logs."""
        for job in ("update_securities", "update_material_facts"):
            _logger.getChild(job).error("Exited with code %d", 1)

        assert [text.splitlines()[0] for text in sent_texts] == [
            "ERROR error_notifications_test.update_securities",
            "ERROR error_notifications_test.update_material_facts",
        ]

    def test_does_not_send_a_warning(self, sent_texts: list[str]) -> None:
        _logger.warning("Will succeed later")

        assert sent_texts == []

    def test_the_end_of_a_worker_that_hangs_is_not_sent(
        self, sent_texts: list[str]
    ) -> None:
        """Every worker is a new process, so each of them would send one."""
        try:
            sys.exit(1)
        except SystemExit:
            _logger.exception("Error handling request %s", "/")

        assert sent_texts == []

    def test_sends_a_repeated_error_once_an_hour(
        self, sent_texts: list[str], monkeypatch: pytest.MonkeyPatch
    ) -> None:
        for now in (0, 1, 3599, 3600, 3601):
            monkeypatch.setattr(
                error_notifications, "monotonic", lambda now=now: float(now)
            )
            _raise_and_log(ValueError(f"at {now}"))

        first, second = sent_texts
        assert "Repeated" not in first
        assert second.endswith("Repeated 2 times since the last notification")

    def test_a_number_in_the_message_does_not_make_another_error(
        self, sent_texts: list[str]
    ) -> None:
        """Gunicorn writes the pid into it, so a crash loop would send no end."""
        for pid in (399, 400):
            message = f"Worker (pid:{pid}) was sent SIGKILL! Perhaps out of memory?"
            _logger.error(message)

        assert len(sent_texts) == 1

    def test_another_message_at_the_same_place_is_another_error(
        self, sent_texts: list[str]
    ) -> None:
        """Every log of Gunicorn has the place of its own wrapper."""
        for message in ("Worker failed to boot", "Worker timed out"):
            _logger.error(message)

        assert len(sent_texts) == 2

    def test_the_same_message_at_another_place_is_another_error(
        self, sent_texts: list[str]
    ) -> None:
        _logger.error("Failed to save")
        _logger.error("Failed to save")

        assert len(sent_texts) == 2

    def test_another_exception_at_the_same_place_is_another_error(
        self, sent_texts: list[str]
    ) -> None:
        _raise_and_log(ValueError())
        _raise_and_log(KeyError())

        assert len(sent_texts) == 2

    def test_a_failure_logs_a_warning_and_the_next_occurrence_is_sent(
        self, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
    ) -> None:
        send = Mock(side_effect=notifications.NotificationError("HTTP 401"))
        monkeypatch.setattr(notifications, "send", send)

        _raise_and_log(ValueError())

        assert [
            (record.levelno, record.getMessage())
            for record in caplog.records
            if record.name == error_notifications.__name__
        ] == [(logging.WARNING, "Failed to send an error notification: HTTP 401")]

        _raise_and_log(ValueError())

        assert send.call_count == 2

    def test_does_not_wait_for_the_sending_in_the_background(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        answer, answered = Event(), Event()

        def send(_text: str) -> None:
            answer.wait(5)
            answered.set()

        monkeypatch.setattr(notifications, "send", send)
        handler = ErrorNotificationHandler(in_background=True)

        handler.handle(_logger.makeRecord("test", logging.ERROR, "", 1, "", (), None))

        assert not answered.is_set()
        answer.set()
        assert answered.wait(5)

    def test_a_log_of_a_daemon_thread_is_sent_before_the_process_ends(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """The scheduler logs a skipped run from one, just before it may stop."""
        sent, is_daemon = Event(), []

        def send(_text: str) -> None:
            is_daemon.append(current_thread().daemon)
            sent.set()

        monkeypatch.setattr(notifications, "send", send)
        handler = ErrorNotificationHandler(in_background=True)
        record = _logger.makeRecord("test", logging.ERROR, "", 1, "", (), None)

        Thread(target=handler.handle, args=(record,), daemon=True).start()

        assert sent.wait(5)
        assert is_daemon == [False]


@pytest.mark.urls(__name__)
class TestRequestErrors:
    def test_an_unhandled_exception_sends_the_route_without_the_url(
        self, sent_texts: list[str]
    ) -> None:
        response = Client(raise_request_exception=False).get("/raises/Alice/")

        assert response.status_code == 500
        [text] = sent_texts
        first, message, place = text.splitlines()
        assert first == "ERROR django.request"
        assert message == "Unhandled exception in GET /raises/<str:name>/"
        assert place.startswith(
            "LookupError at main/core/tests/unit/test_error_notifications.py:"
        )

    def test_the_same_exception_on_another_route_is_the_same_error(
        self, sent_texts: list[str]
    ) -> None:
        """An outage of Redis fails almost every route at the same place."""
        client = Client(raise_request_exception=False)
        client.get("/raises/Alice/")
        client.get("/raises-too/Alice/")

        assert len(sent_texts) == 1

    def test_a_5xx_that_a_view_returns_is_not_sent(self, sent_texts: list[str]) -> None:
        response = Client().get("/returns-502/")

        assert response.status_code == 502
        assert sent_texts == []

    def test_a_wrong_host_is_not_sent(self, sent_texts: list[str]) -> None:
        """Anyone on the internet can send one."""
        response = Client().get("/returns-502/", headers={"host": "evil.example"})

        assert response.status_code == 400
        assert sent_texts == []


@pytest.mark.parametrize(("environment", "count"), [(Env.PROD, 1), (Env.DEV, 0)])
def test_errors_are_sent_only_in_prod(
    monkeypatch: pytest.MonkeyPatch, environment: Env, count: int
) -> None:
    monkeypatch.setattr(error_notifications, "env", Mock(ENV=environment))
    logger = logging.Logger("another")  # noqa: LOG001

    enable_error_notifications(logger)

    assert len(logger.handlers) == count
