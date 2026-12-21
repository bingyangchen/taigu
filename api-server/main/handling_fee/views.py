import json
import logging
from datetime import datetime

from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_http_methods

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.handling_fee.models import HandlingFeeDiscountRecord

logger = logging.getLogger(__name__)


@require_http_methods(["POST", "GET"])
@require_login
@rate_limit(rate=2)
def create_or_list_discount(request: HttpRequest) -> JsonResponse:
    if request.method == "POST":
        return _create_discount(request)
    if request.method == "GET":
        return _list_discounts(request)
    return JsonResponse({"message": "Method Not Allowed"}, status=405)


@require_http_methods(["PUT", "DELETE"])
@require_login
@rate_limit(rate=1)
def update_or_delete_discount(
    request: HttpRequest, discount_id: str | int
) -> JsonResponse:
    if request.method == "PUT":
        return _update_discount(request, discount_id)
    if request.method == "DELETE":
        return _delete_discount(request, discount_id)
    return JsonResponse({"message": "Method Not Allowed"}, status=405)


def _create_discount(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)

    if (date := payload.get("date")) is None or (
        amount := payload.get("amount")
    ) is None:
        return JsonResponse({"message": "Data Not Sufficient"}, status=400)

    if amount < 0:
        return JsonResponse({"message": "Amount must be positive"}, status=400)

    try:
        date = datetime.strptime(str(date), "%Y-%m-%d").date()
    except ValueError:
        return JsonResponse({"message": "Invalid Date Format"}, status=400)

    discount = HandlingFeeDiscountRecord.objects.create(
        owner=request.user, date=date, amount=amount, memo=payload.get("memo", "")
    )
    return JsonResponse(
        {
            "id": discount.pk,
            "date": discount.date,
            "amount": discount.amount,
            "memo": discount.memo,
        }
    )


def _list_discounts(request: HttpRequest) -> JsonResponse:
    discounts = (
        HandlingFeeDiscountRecord.objects.filter(owner=request.user)
        .values("id", "date", "amount", "memo")
        .order_by("-date", "-created_at")
    )
    return JsonResponse({"data": list(discounts)})


def _update_discount(request: HttpRequest, discount_id: str | int) -> JsonResponse:
    payload = json.loads(request.body)
    if (date := payload.get("date")) is not None:
        try:
            date = datetime.strptime(str(date), "%Y-%m-%d").date()
        except ValueError:
            return JsonResponse({"message": "Invalid Date Format"}, status=400)
    if (amount := payload.get("amount")) is not None and amount < 0:
        return JsonResponse({"message": "Amount must be positive"}, status=400)

    discount = HandlingFeeDiscountRecord.objects.get(
        pk=int(discount_id), owner=request.user
    )
    if date is not None:
        discount.date = date
    if amount is not None:
        discount.amount = amount
    if (memo := payload.get("memo")) is not None:
        discount.memo = memo
    discount.save()

    return JsonResponse(
        {
            "id": discount.pk,
            "date": discount.date,
            "amount": discount.amount,
            "memo": discount.memo,
        }
    )


def _delete_discount(request: HttpRequest, discount_id: str | int) -> JsonResponse:
    HandlingFeeDiscountRecord.objects.get(
        pk=int(discount_id), owner=request.user
    ).delete()
    return JsonResponse({})
