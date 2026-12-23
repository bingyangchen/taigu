import json
from http import HTTPStatus

from django.core.exceptions import ObjectDoesNotExist
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from main.billing.services.entitlements import (
    QuotaExceededError,
    assert_can_create_trade_plan,
)
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.market.models import Security
from main.trade_plan.models import TradePlan


@require_http_methods(["GET", "POST"])
def create_or_list_trade_plans(request: HttpRequest) -> JsonResponse:
    if request.method == "GET":
        return list_trade_plans(request)
    return create_trade_plan(request)


@require_POST
@require_login
@rate_limit(rate=1)
def create_trade_plan(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)

    if (
        (not (sid := payload.get("sid")))
        or (not (plan_type := payload.get("plan_type")))
        or ((target_price := payload.get("target_price")) is None)
        or ((target_quantity := payload.get("target_quantity")) is None)
    ):
        return JsonResponse(
            {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
        )

    target_quantity = int(target_quantity)
    if target_quantity < 0:
        return JsonResponse(
            {"message": "Target quantity must be positive"},
            status=HTTPStatus.BAD_REQUEST,
        )

    try:
        assert_can_create_trade_plan(request.user)
    except QuotaExceededError as error:
        return error.to_response()

    try:
        security = Security.objects.get(pk=str(sid))
    except ObjectDoesNotExist:
        return JsonResponse(
            {"message": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    plan = TradePlan.objects.create(
        owner=request.user,
        security=security,
        plan_type=plan_type,
        target_price=target_price,
        target_quantity=target_quantity,
    )
    return JsonResponse(
        {
            "id": plan.pk,
            "sid": plan.security_id,
            "company_name": plan.security.name,
            "plan_type": plan.plan_type,
            "target_price": plan.target_price,
            "target_quantity": plan.target_quantity,
        }
    )


@require_GET
@require_login
@rate_limit(rate=2)
def list_trade_plans(request: HttpRequest) -> JsonResponse:
    if sids := [
        sid for sid in request.GET.get("sids", "").strip(",").split(",") if sid
    ]:
        query_set = request.user.trade_plans.filter(security_id__in=sids)
    else:
        query_set = request.user.trade_plans.all()

    query_set = query_set.select_related("security")
    return JsonResponse(
        {
            "data": [
                {
                    "id": plan.pk,
                    "sid": plan.security_id,
                    "company_name": plan.security.name,
                    "plan_type": plan.plan_type,
                    "target_price": plan.target_price,
                    "target_quantity": plan.target_quantity,
                }
                for plan in query_set
            ]
        }
    )


@require_login
@rate_limit(rate=1, capacity=5)
@require_http_methods(["POST", "DELETE"])
def update_or_delete_trade_plan(
    request: HttpRequest, trade_plan_id: str | int
) -> JsonResponse:
    if request.method == "POST":
        return _update_trade_plan(request, trade_plan_id)
    return _delete_trade_plan(request, trade_plan_id)


def _update_trade_plan(request: HttpRequest, trade_plan_id: str | int) -> JsonResponse:
    payload = json.loads(request.body)

    if (
        (not (sid := payload.get("sid")))
        or (not (plan_type := payload.get("plan_type")))
        or ((target_price := payload.get("target_price")) is None)
        or ((target_quantity := payload.get("target_quantity")) is None)
    ):
        return JsonResponse(
            {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
        )

    target_quantity = int(target_quantity)
    if target_quantity < 0:
        return JsonResponse(
            {"message": "Target quantity must be positive"},
            status=HTTPStatus.BAD_REQUEST,
        )

    try:
        security = Security.objects.get(pk=str(sid))
    except ObjectDoesNotExist:
        return JsonResponse(
            {"message": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    plan = TradePlan.objects.get(pk=int(trade_plan_id), owner=request.user)
    plan.security = security
    plan.plan_type = plan_type
    plan.target_price = target_price
    plan.target_quantity = target_quantity
    plan.save()
    return JsonResponse(
        {
            "id": plan.pk,
            "sid": plan.security_id,
            "company_name": plan.security.name,
            "plan_type": plan.plan_type,
            "target_price": plan.target_price,
            "target_quantity": plan.target_quantity,
        }
    )


def _delete_trade_plan(request: HttpRequest, trade_plan_id: str | int) -> JsonResponse:
    TradePlan.objects.get(pk=int(trade_plan_id), owner=request.user).delete()
    return JsonResponse({})
