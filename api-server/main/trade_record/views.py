import json
from datetime import date, datetime
from http import HTTPStatus

from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import F, QuerySet
from django.http import HttpRequest, JsonResponse, StreamingHttpResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from main.account.models import User
from main.billing.services.entitlements import (
    QuotaExceededError,
    assert_can_add_holding,
    assert_can_create_trade_record,
)
from main.core.data_change import append_data_change_log, get_last_revision
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import limit_record_writes, rate_limit
from main.core.models import DataChangeLog
from main.core.streaming import stream_json_list
from main.market.models import Security
from main.trade_record.models import TradeRecord

TRADE_RECORD_SUBJECT = DataChangeLog.Subject.TRADE_RECORD

# The changes a client missed are loaded into memory at once, so a client further
# behind gets every record in a stream instead.
_MAX_CHANGES_BEHIND = 1000

_INVALID_DEAL_DATE_MESSAGE = "Invalid deal date"
_FUTURE_DEAL_DATE_MESSAGE = "Deal date must not be later than today"


@require_login
@rate_limit(rate=2)
@require_http_methods(["GET", "POST"])
def create_or_list(request: HttpRequest) -> JsonResponse | StreamingHttpResponse:
    if request.method == "GET":
        return _list(request)
    return _create(request)


def _list(request: HttpRequest) -> JsonResponse | StreamingHttpResponse:
    # Read before the records, so a change saved in between is sent again next time.
    last_revision = get_last_revision(user=request.user, subject=TRADE_RECORD_SUBJECT)
    since_revision = request.GET.get("since_revision")
    if since_revision is not None:
        changes = _get_changes_since(request.user, int(since_revision), last_revision)
        if changes is not None:
            return _make_changes_response(request.user, changes, last_revision)
    return stream_json_list(
        "updates",
        _select_response_fields(request.user.trade_records),
        last_revision=last_revision,
        deletes=[],
        is_full_snapshot=True,
    )


def _get_changes_since(
    user: User, since_revision: int, last_revision: int
) -> list[DataChangeLog] | None:
    """
    None means the client needs every record, because it is too far behind or the log
    no longer holds, or never held, the change it last synced (`since_revision`).
    """
    if last_revision - since_revision > _MAX_CHANGES_BEHIND:
        return None
    changes = list(
        DataChangeLog.objects.filter(
            user=user,
            subject=TRADE_RECORD_SUBJECT,
            revision__range=(since_revision, last_revision),
        ).order_by("revision")
    )
    if not changes or changes[0].revision != since_revision:
        return None
    return changes[1:]


def _make_changes_response(
    user: User, changes: list[DataChangeLog], last_revision: int
) -> JsonResponse:
    updated_record_ids = {
        int(change.subject_id)
        for change in changes
        if change.operation == DataChangeLog.Operation.UPSERT
    }
    deleted_record_ids = [
        int(change.subject_id)
        for change in changes
        if change.operation == DataChangeLog.Operation.DELETE
    ]
    updated_records = user.trade_records.filter(pk__in=updated_record_ids)
    return JsonResponse(
        {
            "last_revision": last_revision,
            "updates": list(_select_response_fields(updated_records)),
            "deletes": deleted_record_ids,
            "is_full_snapshot": False,
        }
    )


@limit_record_writes
def _create(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)

    if (
        (not (deal_time := payload.get("deal_time")))
        or (not (sid := payload.get("sid")))
        or ((deal_price := payload.get("deal_price")) is None)
        or ((deal_quantity := payload.get("deal_quantity")) is None)
        or ((handling_fee := payload.get("handling_fee")) is None)
    ):
        return JsonResponse(
            {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
        )

    if deal_price < 0:
        return JsonResponse(
            {"message": "Deal price must be positive"}, status=HTTPStatus.BAD_REQUEST
        )
    if handling_fee < 0:
        return JsonResponse(
            {"message": "Handling fee must be positive"}, status=HTTPStatus.BAD_REQUEST
        )
    try:
        deal_date = _parse_deal_date(deal_time)
    except _InvalidDealDateError as error:
        return JsonResponse({"message": str(error)}, status=HTTPStatus.BAD_REQUEST)

    try:
        assert_can_create_trade_record(request.user)
        assert_can_add_holding(request.user, str(sid), int(deal_quantity))
    except QuotaExceededError as error:
        return error.to_response()

    try:
        security = Security.objects.get(pk=str(sid))
    except ObjectDoesNotExist:
        return JsonResponse(
            {"message": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    with transaction.atomic():
        record = TradeRecord.objects.create(
            owner=request.user,
            security=security,
            deal_time=deal_date,
            deal_price=float(deal_price),
            deal_quantity=int(deal_quantity),
            handling_fee=int(handling_fee),
        )
        append_data_change_log(
            user=request.user,
            subject=TRADE_RECORD_SUBJECT,
            subject_id=record.pk,
            operation=DataChangeLog.Operation.UPSERT,
        )
    return JsonResponse(_serialize_trade_record(record))


@require_login
@rate_limit(rate=1, capacity=5)
@require_http_methods(["POST", "DELETE"])
def update_or_delete(request: HttpRequest, trade_record_id: str | int) -> JsonResponse:
    if request.method == "POST":
        return _update(request, trade_record_id)
    return _delete(request, trade_record_id)


@limit_record_writes
def _update(request: HttpRequest, trade_record_id: str | int) -> JsonResponse:
    payload = json.loads(request.body)

    if (
        (not (deal_time := payload.get("deal_time")))
        or (not (sid := payload.get("sid")))
        or ((deal_price := payload.get("deal_price")) is None)
        or ((deal_quantity := payload.get("deal_quantity")) is None)
        or ((handling_fee := payload.get("handling_fee")) is None)
    ):
        return JsonResponse(
            {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
        )

    if deal_price < 0:
        return JsonResponse(
            {"message": "Deal price must be positive"}, status=HTTPStatus.BAD_REQUEST
        )
    if handling_fee < 0:
        return JsonResponse(
            {"message": "Handling fee must be positive"}, status=HTTPStatus.BAD_REQUEST
        )
    try:
        deal_date = _parse_deal_date(deal_time)
    except _InvalidDealDateError as error:
        return JsonResponse({"message": str(error)}, status=HTTPStatus.BAD_REQUEST)

    try:
        security = Security.objects.get(pk=str(sid))
    except ObjectDoesNotExist:
        return JsonResponse(
            {"message": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    with transaction.atomic():
        record = TradeRecord.objects.select_for_update().get(
            pk=int(trade_record_id), owner=request.user
        )
        record.security = security
        record.deal_time = deal_date
        record.deal_price = float(deal_price)
        record.deal_quantity = int(deal_quantity)
        record.handling_fee = int(handling_fee)
        record.save()
        append_data_change_log(
            user=request.user,
            subject=TRADE_RECORD_SUBJECT,
            subject_id=record.pk,
            operation=DataChangeLog.Operation.UPSERT,
        )
    return JsonResponse(_serialize_trade_record(record))


def _delete(request: HttpRequest, trade_record_id: str | int) -> JsonResponse:
    with transaction.atomic():
        record = TradeRecord.objects.select_for_update().get(
            pk=int(trade_record_id), owner=request.user
        )
        record_id = record.pk
        record.delete()
        append_data_change_log(
            user=request.user,
            subject=TRADE_RECORD_SUBJECT,
            subject_id=record_id,
            operation=DataChangeLog.Operation.DELETE,
        )
    return JsonResponse({})


class _InvalidDealDateError(Exception):
    pass


def _parse_deal_date(deal_time: object) -> date:
    try:
        deal_date = datetime.strptime(str(deal_time), "%Y-%m-%d").date()
    except ValueError as error:
        raise _InvalidDealDateError(_INVALID_DEAL_DATE_MESSAGE) from error
    # REC-R1 counts today in Taiwan, and TIME_ZONE is Asia/Taipei.
    if deal_date > timezone.localdate():
        raise _InvalidDealDateError(_FUTURE_DEAL_DATE_MESSAGE)
    return deal_date


def _select_response_fields(records: QuerySet[TradeRecord]) -> QuerySet:
    return records.order_by("-deal_time", "-created_at").values(
        "id",
        "deal_time",
        "deal_price",
        "deal_quantity",
        "handling_fee",
        sid=F("security_id"),
        company_name=F("security__name"),
    )


def _serialize_trade_record(record: TradeRecord) -> dict:
    return {
        "id": record.pk,
        "deal_time": record.deal_time,
        "sid": record.security_id,
        "company_name": record.security.name,
        "deal_price": record.deal_price,
        "deal_quantity": record.deal_quantity,
        "handling_fee": record.handling_fee,
    }
