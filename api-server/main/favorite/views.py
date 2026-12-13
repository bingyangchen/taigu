from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET, require_http_methods

from main.billing.services.entitlements import (
    QuotaExceededError,
    assert_can_add_favorite,
)
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.favorite.models import Favorite
from main.market.models import Security


@require_login
@rate_limit(rate=1)
@require_http_methods(["POST", "DELETE"])
def create_or_delete_favorite(request: HttpRequest, sid: str) -> JsonResponse:
    if request.method == "POST":
        return _create_favorite(request, sid)
    elif request.method == "DELETE":
        return _delete_favorite(request, sid)
    else:
        return JsonResponse({"message": "Method Not Allowed"}, status=405)


def _create_favorite(request: HttpRequest, sid: str) -> JsonResponse:
    try:
        assert_can_add_favorite(request.user, sid)
    except QuotaExceededError as error:
        return error.to_response()

    security = Security.objects.get(pk=sid)
    Favorite.objects.get_or_create(owner=request.user, security=security)
    return JsonResponse({"sid": sid})


def _delete_favorite(request: HttpRequest, sid: str) -> JsonResponse:
    security = Security.objects.get(pk=sid)
    Favorite.objects.get(owner=request.user, security=security).delete()
    return JsonResponse({"sid": sid})


@require_GET
@require_login
@rate_limit(rate=2)
def list_favorites(request: HttpRequest) -> JsonResponse:
    query_set = Favorite.objects.filter(owner=request.user)
    return JsonResponse({"data": [favorite.security_id for favorite in query_set]})
