from collections.abc import Callable
from http import HTTPStatus

from django.contrib.auth import authenticate
from django.http import HttpRequest, HttpResponse

from main.account.cookies import (
    delete_access_cookie,
    get_access_token,
    has_auth_cookie_been_handled,
)


def check_login_status_middleware(
    get_response: Callable[..., HttpResponse],
) -> Callable:
    def middleware(request: HttpRequest) -> HttpResponse:
        token: str = get_access_token(request).strip()
        user = authenticate(request, token=token)  # MyBackend also sets request.user
        token = token if user else ""

        response = get_response(request)

        if response.status_code == HTTPStatus.UNAUTHORIZED or (
            not has_auth_cookie_been_handled(response)
            and get_access_token(request)
            and not token
        ):
            response = delete_access_cookie(response)

        return response

    return middleware
