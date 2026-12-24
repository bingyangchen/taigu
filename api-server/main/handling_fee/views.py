import json
from datetime import datetime
from http import HTTPStatus

from django.db.models import QuerySet
from django.http import HttpRequest, JsonResponse, StreamingHttpResponse
from django.views.decorators.http import require_http_methods

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.streaming import stream_json_list
from main.core.text import NotTextError, TextTooLongError, clean_text
from main.handling_fee.models import MEMO_MAX_LENGTH, HandlingFeeDiscountRecord

_MEMO_NOT_TEXT_MESSAGE = "備註需為文字。"
_MEMO_TOO_LONG_MESSAGE = f"備註不能超過 {MEMO_MAX_LENGTH:,} 個字。"


@require_http_methods(["POST", "GET"])
@require_login
@rate_limit(rate=2)
def create_or_list_discount(
    request: HttpRequest,
) -> JsonResponse | StreamingHttpResponse:
    if request.method == "POST":
        return _create_discount(request)
    return _list_discounts(request)


@require_http_methods(["PUT", "DELETE"])
@require_login
@rate_limit(rate=1, capacity=5)
def update_or_delete_discount(
    request: HttpRequest, discount_id: str | int
) -> JsonResponse:
    if request.method == "PUT":
        return _update_discount(request, discount_id)
    return _delete_discount(request, discount_id)


@rate_limit(rate=1000 / (24 * 60 * 60), capacity=1000)
def _create_discount(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)

    if (date := payload.get("date")) is None or (
        amount := payload.get("amount")
    ) is None:
        return JsonResponse(
            {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
        )

    if amount < 0:
        return JsonResponse(
            {"message": "Amount must be positive"}, status=HTTPStatus.BAD_REQUEST
        )

    try:
        date = datetime.strptime(str(date), "%Y-%m-%d").date()
    except ValueError:
        return JsonResponse(
            {"message": "Invalid Date Format"}, status=HTTPStatus.BAD_REQUEST
        )

    try:
        memo = clean_text(payload.get("memo"), MEMO_MAX_LENGTH)
    except NotTextError:
        return JsonResponse(
            {"message": _MEMO_NOT_TEXT_MESSAGE}, status=HTTPStatus.BAD_REQUEST
        )
    except TextTooLongError:
        return JsonResponse(
            {"message": _MEMO_TOO_LONG_MESSAGE}, status=HTTPStatus.BAD_REQUEST
        )

    discount = HandlingFeeDiscountRecord.objects.create(
        owner=request.user, date=date, amount=amount, memo=memo
    )
    return JsonResponse(
        _select_response_fields(HandlingFeeDiscountRecord.objects.all()).get(
            pk=discount.pk
        )
    )


def _list_discounts(request: HttpRequest) -> StreamingHttpResponse:
    return stream_json_list(
        "data",
        _select_response_fields(
            HandlingFeeDiscountRecord.objects.filter(owner=request.user).order_by(
                "-date", "-created_at"
            )
        ),
    )


def _update_discount(request: HttpRequest, discount_id: str | int) -> JsonResponse:
    payload = json.loads(request.body)
    if (date := payload.get("date")) is not None:
        try:
            date = datetime.strptime(str(date), "%Y-%m-%d").date()
        except ValueError:
            return JsonResponse(
                {"message": "Invalid Date Format"}, status=HTTPStatus.BAD_REQUEST
            )
    if (amount := payload.get("amount")) is not None and amount < 0:
        return JsonResponse(
            {"message": "Amount must be positive"}, status=HTTPStatus.BAD_REQUEST
        )
    if (memo := payload.get("memo")) is not None:
        try:
            memo = clean_text(memo, MEMO_MAX_LENGTH)
        except NotTextError:
            return JsonResponse(
                {"message": _MEMO_NOT_TEXT_MESSAGE}, status=HTTPStatus.BAD_REQUEST
            )
        except TextTooLongError:
            return JsonResponse(
                {"message": _MEMO_TOO_LONG_MESSAGE}, status=HTTPStatus.BAD_REQUEST
            )

    discount = HandlingFeeDiscountRecord.objects.get(
        pk=int(discount_id), owner=request.user
    )
    if date is not None:
        discount.date = date
    if amount is not None:
        discount.amount = amount
    if memo is not None:
        discount.memo = memo
    discount.save()

    return JsonResponse(
        _select_response_fields(HandlingFeeDiscountRecord.objects.all()).get(
            pk=discount.pk
        )
    )


def _delete_discount(request: HttpRequest, discount_id: str | int) -> JsonResponse:
    HandlingFeeDiscountRecord.objects.get(
        pk=int(discount_id), owner=request.user
    ).delete()
    return JsonResponse({})


def _select_response_fields(discounts: QuerySet[HandlingFeeDiscountRecord]) -> QuerySet:
    return discounts.values("id", "date", "amount", "memo")
