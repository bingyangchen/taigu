import json
from collections.abc import Iterator
from datetime import date
from typing import Any

import pytest

from main.core.streaming import stream_json_list


class _FakeRows:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def iterator(self, chunk_size: int) -> Iterator[dict[str, Any]]:
        yield from self._rows


@pytest.mark.parametrize("row_count", [0, 1, 1999, 2000, 2001, 4500])
def test_response_holds_every_row(row_count: int) -> None:
    rows = [{"id": index, "name": "台積電"} for index in range(row_count)]

    response = stream_json_list("data", _FakeRows(rows))  # type: ignore[arg-type]

    assert response["Content-Type"] == "application/json"
    assert json.loads(response.getvalue()) == {"data": rows}


def test_other_fields_go_next_to_the_list() -> None:
    rows = [{"deal_time": date(2026, 12, 1)}]

    response = stream_json_list(
        "updates",
        _FakeRows(rows),  # type: ignore[arg-type]
        last_revision=3,
        deletes=[],
        is_full_snapshot=True,
    )

    assert json.loads(response.getvalue()) == {
        "updates": [{"deal_time": "2026-12-01"}],
        "last_revision": 3,
        "deletes": [],
        "is_full_snapshot": True,
    }


def test_query_that_fails_at_once_raises_in_the_view() -> None:
    """
    The middleware adds the CORS headers only to a 500 raised in the view, and the
    frontend cannot read a response without them.
    """

    class _UnreadableRows(_FakeRows):
        def iterator(self, chunk_size: int) -> Iterator[dict[str, Any]]:
            raise ConnectionError
            yield

    with pytest.raises(ConnectionError):
        stream_json_list("data", _UnreadableRows([]))  # type: ignore[arg-type]


def test_response_that_fails_midway_is_not_valid_json() -> None:
    """The status code is already 200, so this is how the frontend sees the failure."""

    class _FailingRows(_FakeRows):
        def iterator(self, chunk_size: int) -> Iterator[dict[str, Any]]:
            yield from super().iterator(chunk_size)
            raise ConnectionError

    response = stream_json_list(
        "data",
        _FailingRows([{"id": index} for index in range(2500)]),  # type: ignore[arg-type]
    )
    received = []
    with pytest.raises(ConnectionError):
        received.extend(response)

    assert received
    with pytest.raises(json.JSONDecodeError):
        json.loads(b"".join(received))
