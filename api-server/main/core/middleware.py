from collections.abc import Callable
from http import HTTPStatus

from django.conf import settings
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.urls import Resolver404, resolve


def check_api_version_middleware(get_response: Callable[..., HttpResponse]) -> Callable:
    def middleware(request: HttpRequest) -> HttpResponse:
        is_too_old = _parse_api_version(request) < settings.MIN_API_VERSION
        if is_too_old and _should_check_api_version(request):
            return JsonResponse(
                {
                    "message": "Taigu 釋出新版本了，請切換到其他頁面或重新整理，再試一次。",
                    "code": "FRONTEND_TOO_OLD",
                },
                status=HTTPStatus.NOT_ACCEPTABLE,
            )
        return get_response(request)

    return middleware


def _parse_api_version(request: HttpRequest) -> int:
    try:
        for media_type in request.accepted_types:
            if "version" in media_type.params:
                return int(media_type.params["version"])
    except ValueError:
        # Django also raises it for an Accept header that it cannot decode.
        pass
    return 0


def _should_check_api_version(request: HttpRequest) -> bool:
    try:
        view = resolve(request.path_info).func
    except Resolver404:
        # An old frontend may call an endpoint that is already deleted (UPDATE-R3.5).
        return True
    return not getattr(view, "skips_api_version_check", False)
