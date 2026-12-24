import json
from collections.abc import Iterator
from itertools import batched
from typing import Any

from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import QuerySet
from django.http import StreamingHttpResponse

_BATCH_SIZE = 2000


def stream_json_list(
    list_name: str, rows: QuerySet, **other_fields: Any
) -> StreamingHttpResponse:
    """
    Responds with a JSON object that holds every row under `list_name`, next to
    `other_fields`. `rows` must be a `values()` query, whose dicts go into the list as
    they are. See "回傳大量資料的 Endpoint" in docs/specs/architecture.md.
    """
    batches = batched(rows.iterator(chunk_size=_BATCH_SIZE), _BATCH_SIZE, strict=False)

    # Read here and not in the generator, which runs after the middleware: a query that
    # fails at once then gets a 500 with the CORS headers the frontend needs to read it.
    first_batch = next(batches, ())

    return StreamingHttpResponse(
        _render_json(list_name, first_batch, batches, other_fields),
        content_type="application/json",
    )


def _render_json(
    list_name: str,
    first_batch: tuple[dict[str, Any], ...],
    other_batches: Iterator[tuple[dict[str, Any], ...]],
    other_fields: dict[str, Any],
) -> Iterator[str]:
    yield f"{{{json.dumps(list_name)}: [{_render_list_items(first_batch)}"
    for batch in other_batches:
        yield f", {_render_list_items(batch)}"
    yield f"], {json.dumps(other_fields)[1:]}" if other_fields else "]}"


def _render_list_items(batch: tuple[dict[str, Any], ...]) -> str:
    return json.dumps(batch, cls=DjangoJSONEncoder)[1:-1]
