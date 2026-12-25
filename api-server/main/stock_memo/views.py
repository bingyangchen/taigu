import json
from http import HTTPStatus

from django.core.exceptions import ObjectDoesNotExist
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET, require_POST

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.text import NotTextError, TextTooLongError, clean_text
from main.market.models import Security
from main.stock_memo.models import NOTE_MAX_LENGTH, StockMemo

_MAX_COMPANY_INFO_SIDS = 10


@require_POST
@require_login
@rate_limit(rate=1, capacity=5)
def update_or_create_stock_memo(request: HttpRequest, sid: str) -> JsonResponse:
    try:
        note = clean_text(json.loads(request.body)["note"], NOTE_MAX_LENGTH)
    except NotTextError:
        return JsonResponse(
            {"message": "筆記需為文字。"}, status=HTTPStatus.BAD_REQUEST
        )
    except TextTooLongError:
        return JsonResponse(
            {"message": f"筆記不能超過 {NOTE_MAX_LENGTH:,} 個字。"},
            status=HTTPStatus.BAD_REQUEST,
        )

    try:
        security = Security.objects.get(pk=sid)
    except ObjectDoesNotExist:
        return JsonResponse(
            {"message": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    memo, _created = StockMemo.objects.update_or_create(
        owner=request.user, security=security, defaults={"note": note}
    )
    return JsonResponse(
        {
            "sid": memo.security_id,
            "company_name": memo.security.name,
            "business": security.business,
            "note": memo.note,
        }
    )


@require_GET
@require_login
@rate_limit(rate=3)
def list_company_info(request: HttpRequest) -> JsonResponse:
    sids = [sid for sid in request.GET.get("sids", "").strip(",").split(",") if sid]
    if not sids:
        return JsonResponse(
            {"message": "sids is required."}, status=HTTPStatus.BAD_REQUEST
        )
    if len(sids) > _MAX_COMPANY_INFO_SIDS:
        return JsonResponse(
            {"message": f"sids must not list more than {_MAX_COMPANY_INFO_SIDS}."},
            status=HTTPStatus.BAD_REQUEST,
        )

    security_query_set = Security.objects.prefetch_related("material_facts").filter(
        pk__in=sids
    )
    memo_query_set = request.user.stock_memos.filter(security_id__in=sids)  # type: ignore
    security_id_to_memo = {memo.security_id: memo.note for memo in memo_query_set}
    result = {}
    for security in security_query_set:
        result[security.pk] = {
            "sid": security.pk,
            "company_name": security.name,
            "business": security.business,
            "note": security_id_to_memo.get(security.pk, ""),
            "material_facts": sorted(
                [
                    {
                        "date_time": m.date_time,
                        "title": m.title,
                        "description": m.description,
                    }
                    for m in security.material_facts.all()  # type: ignore
                ],
                key=lambda x: x["date_time"],
                reverse=True,
            ),
        }
    return JsonResponse(result)
