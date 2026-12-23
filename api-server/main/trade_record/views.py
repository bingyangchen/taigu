import json
from datetime import date, datetime
from http import HTTPStatus

from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.http import HttpRequest, JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from main.billing.services.entitlements import (
    QuotaExceededError,
    assert_can_add_holding,
    assert_can_create_trade_record,
)
from main.core.data_change import append_data_change_log, get_last_revision
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.models import DataChangeLog
from main.market.models import Security
from main.trade_record.models import TradeRecord

TRADE_RECORD_SUBJECT = DataChangeLog.Subject.TRADE_RECORD
_INVALID_DEAL_DATE_MESSAGE = "Invalid deal date"
_FUTURE_DEAL_DATE_MESSAGE = "Deal date must not be later than today"


@require_login
@rate_limit(rate=2)
@require_http_methods(["GET", "POST"])
def create_or_list(request: HttpRequest) -> JsonResponse:
    if request.method == "GET":
        return _list(request)
    return _create(request)


def _list(request: HttpRequest) -> JsonResponse:
    since_revision = request.GET.get("since_revision")
    if since_revision is not None:
        return _list_incremental(request, int(since_revision))
    last_revision = get_last_revision(user=request.user, subject=TRADE_RECORD_SUBJECT)
    return _full_snapshot_response(request, last_revision)


def _list_incremental(request: HttpRequest, since_revision: int) -> JsonResponse:
    change_logs = list(
        DataChangeLog.objects.filter(
            user=request.user,
            subject=TRADE_RECORD_SUBJECT,
            revision__gte=since_revision,
        ).order_by("revision")
    )

    if not change_logs:
        return _full_snapshot_response(request, since_revision)

    first_revision = change_logs[0].revision
    last_revision = change_logs[-1].revision

    # The requested cursor is older than the retained change log window, so
    # deltas would be incomplete. Send a full snapshot to rebuild the client cache.
    if since_revision > 0 and first_revision != since_revision:
        return _full_snapshot_response(request, last_revision)

    if since_revision != 0:
        change_logs = change_logs[1:]

    if not change_logs:
        return JsonResponse(
            {
                "last_revision": since_revision,
                "updates": [],
                "deletes": [],
                "is_full_snapshot": False,
            }
        )

    updated_record_ids = {
        int(log.subject_id)
        for log in change_logs
        if log.operation == DataChangeLog.Operation.UPSERT
    }
    deleted_record_ids = [
        int(log.subject_id)
        for log in change_logs
        if log.operation == DataChangeLog.Operation.DELETE
    ]
    updated_records = (
        request.user.trade_records.filter(pk__in=updated_record_ids)
        .select_related("security")
        .order_by("-deal_time", "-created_at")
    )
    return JsonResponse(
        {
            "last_revision": last_revision,
            "updates": [_serialize_trade_record(record) for record in updated_records],
            "deletes": deleted_record_ids,
            "is_full_snapshot": False,
        }
    )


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


def _full_snapshot_response(request: HttpRequest, last_revision: int) -> JsonResponse:
    query_set = request.user.trade_records.select_related("security").order_by(
        "-deal_time", "-created_at"
    )
    return JsonResponse(
        {
            "last_revision": last_revision,
            "updates": [_serialize_trade_record(record) for record in query_set],
            "deletes": [],
            "is_full_snapshot": True,
        }
    )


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
