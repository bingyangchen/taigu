import json
import logging
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta
from functools import partial, wraps
from http import HTTPStatus

import requests
from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpRequest, JsonResponse
from django.http.request import HttpHeaders
from django.middleware.csrf import REASON_NO_CSRF_COOKIE
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt, csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST
from google.auth import exceptions as google_auth_exceptions
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from google_auth_oauthlib import flow as google_oauth_flow
from pydantic import BaseModel
from redis import RedisError

from main.account import OAuthOrganization
from main.account.cookies import (
    delete_auth_cookies,
    delete_oauth_cookie,
    get_oauth_code_verifier,
    get_refresh_token,
    set_auth_cookies,
    set_oauth_cookie,
)
from main.account.models import AVATAR_URL_MAX_LENGTH, USERNAME_MAX_LENGTH, User
from main.account.services.dev_test_account import get_or_create_dev_test_account
from main.account.services.tokens import (
    InvalidRefreshTokenError,
    issue_token_pair,
    replace_refresh_token,
    revoke_refresh_token,
    rotate_refresh_token,
)
from main.billing.services.entitlements import (
    ensure_billing_profile,
    serialize_account_subscription,
)
from main.core.cache import get_redis_connection
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.text import NotTextError, TextTooLongError, clean_text
from main.env import Env, env
from main.origins import build_frontend_urls
from main.usage.models import DailyActivity, Platform

logger = logging.getLogger(__name__)

# Docs: https://github.com/googleapis/google-api-python-client/blob/main/docs/client-secrets.md
GOOGLE_CLIENT_CONFIG = {
    "web": {
        "client_id": env.GOOGLE_CLIENT_ID,
        "project_id": env.GOOGLE_PROJECT_ID,
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
        "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
        "client_secret": env.GOOGLE_CLIENT_SECRET,
        "redirect_uris": build_frontend_urls("/login", "/settings/account-binding"),
    }
}
SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
]
GOOGLE_REQUEST_TIMEOUT_SECONDS = 10
GOOGLE_LOGIN_FAILED_MESSAGE = "登入失敗，請重新登入。"
GOOGLE_BINDING_FAILED_MESSAGE = "更換綁定的帳號失敗，請再試一次。"
OPEN_SESSION_LAST_LOGIN_UPDATE_INTERVAL = timedelta(minutes=5)

_GOOGLE_FAILURE_COUNT_KEY = "google_failure_count"
_GOOGLE_FAILURE_COUNT_TTL = timedelta(days=1)
_GOOGLE_FAILURES_BEFORE_ERROR = 3


class TokenVerificationResult(BaseModel):
    sub: str
    email: str
    name: str = ""
    picture: str = ""

    def get_username(self) -> str:
        return self.name[:USERNAME_MAX_LENGTH] if self.name.strip() else "使用者"


class GoogleAuthorizationError(Exception):
    def __init__(self, status: int) -> None:
        super().__init__()
        self.status = status


def _raise_for_rejected_authorization(response: requests.Response) -> requests.Response:
    """
    Runs before requests-oauthlib parses the token response, which would otherwise
    turn a 5xx body into an OAuth error. Errors other than `invalid_grant`, such as
    `invalid_client` from a wrong client secret, are left to raise.
    """
    if response.status_code >= HTTPStatus.INTERNAL_SERVER_ERROR:
        response.raise_for_status()
    if (
        response.status_code == HTTPStatus.BAD_REQUEST
        and (body := response.json()).get("error") == "invalid_grant"
    ):
        logger.warning("Google rejected the authorization: %s", body)
        raise GoogleAuthorizationError(status=HTTPStatus.BAD_REQUEST)
    return response


def _verify_with_code_flow(
    code: str, redirect_uri: str, code_verifier: str
) -> TokenVerificationResult:
    flow = google_oauth_flow.Flow.from_client_config(
        GOOGLE_CLIENT_CONFIG, scopes=SCOPES, code_verifier=code_verifier
    )
    flow.redirect_uri = redirect_uri
    flow.oauth2session.register_compliance_hook(
        "access_token_response", _raise_for_rejected_authorization
    )
    try:
        flow.fetch_token(code=code, timeout=GOOGLE_REQUEST_TIMEOUT_SECONDS)
        verified_result = id_token.verify_oauth2_token(
            flow.credentials.id_token,  # type: ignore
            partial(GoogleRequest(), timeout=GOOGLE_REQUEST_TIMEOUT_SECONDS),
            flow.client_config["client_id"],
            clock_skew_in_seconds=10,
        )
    # TransportError subclasses GoogleAuthError, so it must be caught first.
    except (requests.RequestException, google_auth_exceptions.TransportError) as e:
        _log_google_failure(e)
        raise GoogleAuthorizationError(status=HTTPStatus.BAD_GATEWAY) from e
    except (google_auth_exceptions.GoogleAuthError, ValueError) as e:
        # The token comes straight from Google, so no user can cause this.
        logger.exception("Failed to verify the ID token from Google")
        raise GoogleAuthorizationError(status=HTTPStatus.BAD_REQUEST) from e
    # The count only sets a log level, so a login works without Redis.
    with suppress(RedisError):
        get_redis_connection().delete(_GOOGLE_FAILURE_COUNT_KEY)
    return TokenVerificationResult.model_validate(verified_result)


def _log_google_failure(error: Exception) -> None:
    failure_count = 1
    with suppress(RedisError):
        redis = get_redis_connection()
        failure_count = redis.incr(_GOOGLE_FAILURE_COUNT_KEY)
        redis.expire(_GOOGLE_FAILURE_COUNT_KEY, _GOOGLE_FAILURE_COUNT_TTL)
    logger.log(
        logging.ERROR
        if failure_count >= _GOOGLE_FAILURES_BEFORE_ERROR
        else logging.WARNING,
        "Failed to reach Google, %d times in a row",
        failure_count,
        exc_info=error,
    )


def _require_google_authorization(failure_message: str) -> Callable:
    def decorator(func: Callable) -> Callable:
        @wraps(func)
        def wrap(request: HttpRequest) -> JsonResponse:
            code = request.POST.get("code")
            redirect_uri = request.POST.get("redirect_uri")
            if not code or not redirect_uri:
                return JsonResponse(
                    {"message": "Data Not Sufficient"}, status=HTTPStatus.BAD_REQUEST
                )

            code_verifier = get_oauth_code_verifier(
                request, request.POST.get("state", "")
            )
            if code_verifier is None:
                return JsonResponse(
                    {"message": failure_message}, status=HTTPStatus.BAD_REQUEST
                )

            try:
                google_account = _verify_with_code_flow(
                    code, redirect_uri, code_verifier
                )
            except GoogleAuthorizationError as e:
                response = JsonResponse({"message": failure_message}, status=e.status)
            else:
                response = func(request, google_account)
            # The callback URL counts as processed even when Google rejects it
            # (ACCT-R12), so the cookie is deleted whatever the response is.
            return delete_oauth_cookie(response)

        return wrap

    return decorator


def _serialize_account(user: User) -> dict:
    return {
        "id": str(user.id),
        "username": user.username,
        "email": user.email,
        "avatar_url": user.avatar_url or None,
        "is_superuser": user.is_superuser,
        "subscription": serialize_account_subscription(user),
    }


def _set_new_token_pair(response: JsonResponse, user: User) -> JsonResponse:
    token_pair = issue_token_pair(user)
    return set_auth_cookies(response, token_pair.access_token, token_pair.refresh_token)


@ensure_csrf_cookie
@require_GET
def get_authorization_url(request: HttpRequest) -> JsonResponse:
    redirect_uri = request.GET.get("redirect_uri")
    if not redirect_uri:
        return JsonResponse(
            {"message": "redirect_uri is required"}, status=HTTPStatus.BAD_REQUEST
        )

    flow = google_oauth_flow.Flow.from_client_config(
        GOOGLE_CLIENT_CONFIG, scopes=SCOPES, autogenerate_code_verifier=True
    )
    flow.redirect_uri = redirect_uri
    authorization_url, state = flow.authorization_url(include_granted_scopes="true")
    return set_oauth_cookie(
        JsonResponse({"authorization_url": authorization_url}),
        state,
        flow.code_verifier,  # type: ignore
    )


@require_POST
@_require_google_authorization(GOOGLE_LOGIN_FAILED_MESSAGE)
def google_login(
    request: HttpRequest, google_account: TokenVerificationResult
) -> JsonResponse:
    user, _ = User.objects.get_or_create(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id=google_account.sub,
        defaults={
            "email": google_account.email,
            "username": google_account.get_username(),
            "avatar_url": google_account.picture or None,
        },
    )
    ensure_billing_profile(user)
    request.user = user  # type: ignore
    return _set_new_token_pair(JsonResponse({}), user)


# Exempt only so the check below runs before CSRF and every request outside dev
# gets 404; `_dev_login` still checks CSRF.
@csrf_exempt
def dev_login(request: HttpRequest) -> JsonResponse:
    if env.ENV != Env.DEV:
        return JsonResponse({}, status=HTTPStatus.NOT_FOUND)
    return _dev_login(request)


@csrf_protect
@require_POST
def _dev_login(request: HttpRequest) -> JsonResponse:
    return _set_new_token_pair(JsonResponse({}), get_or_create_dev_test_account())


@require_POST
# Login is checked before the OAuth state, so an expired access token gets its 401
# before the state cookie is deleted, and the request retried after the refresh
# still passes the state check.
@require_login
@rate_limit(rate=0.5)
@_require_google_authorization(GOOGLE_BINDING_FAILED_MESSAGE)
def change_google_binding(
    request: HttpRequest, google_account: TokenVerificationResult
) -> JsonResponse:
    already_bound_message = "這個 Google 帳號已綁定其他 Taigu 帳號，請選擇其他帳號。"
    try:
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            if (
                user.oauth_org == OAuthOrganization.GOOGLE
                and user.oauth_id == google_account.sub
            ):
                return JsonResponse(
                    {
                        "code": "GOOGLE_ALREADY_BOUND",
                        "message": "目前已綁定這個 Google 帳號，無需更換。",
                    },
                    status=HTTPStatus.BAD_REQUEST,
                )

            if User.objects.filter(
                oauth_org=OAuthOrganization.GOOGLE, oauth_id=google_account.sub
            ).exists():
                return JsonResponse(
                    {"message": already_bound_message}, status=HTTPStatus.BAD_REQUEST
                )

            token_pair = replace_refresh_token(user, get_refresh_token(request))
            user.oauth_org = OAuthOrganization.GOOGLE
            user.oauth_id = google_account.sub
            user.email = google_account.email
            user.username = google_account.get_username()
            user.avatar_url = google_account.picture or None
            user.save()
            response = JsonResponse(_serialize_account(user))
    except InvalidRefreshTokenError:
        revoke_refresh_token(get_refresh_token(request))
        return delete_auth_cookies(JsonResponse({}, status=HTTPStatus.UNAUTHORIZED))
    except IntegrityError:
        # A different account can bind the same Google identity after the check.
        if (
            User.objects.filter(
                oauth_org=OAuthOrganization.GOOGLE, oauth_id=google_account.sub
            )
            .exclude(pk=request.user.pk)
            .exists()
        ):
            return JsonResponse(
                {"message": already_bound_message}, status=HTTPStatus.BAD_REQUEST
            )
        raise
    return set_auth_cookies(response, token_pair.access_token, token_pair.refresh_token)


def csrf_failure(request: HttpRequest, reason: str = "") -> JsonResponse:
    # Match only Django's known missing/mismatched-token reasons, never origin errors.
    recoverable_reasons = {
        REASON_NO_CSRF_COOKIE,
        "CSRF token missing.",
        "CSRF token from POST incorrect.",
        f"CSRF token from the {HttpHeaders.parse_header_name(settings.CSRF_HEADER_NAME)!r} HTTP header incorrect.",
    }
    return JsonResponse(
        {
            "code": "CSRF_TOKEN_RECOVERABLE"
            if reason in recoverable_reasons
            else "CSRF_FAILED",
            "message": "無法完成操作，請重新整理後再試一次。",
        },
        status=HTTPStatus.FORBIDDEN,
    )


@ensure_csrf_cookie
@require_GET
def csrf_token(request: HttpRequest) -> JsonResponse:
    return JsonResponse({})


@ensure_csrf_cookie
@require_GET
@require_login
def me(request: HttpRequest) -> JsonResponse:
    if request.GET.get("check_session") == "1":
        return JsonResponse({})
    return _get_account(request)


@rate_limit(rate=5)
def _get_account(request: HttpRequest) -> JsonResponse:
    return JsonResponse(_serialize_account(request.user))


@require_POST
@require_login
def open_session(request: HttpRequest) -> JsonResponse:
    platform = request.POST.get("platform")
    if platform not in Platform.values:
        return JsonResponse(
            {"message": "Invalid platform"}, status=HTTPStatus.BAD_REQUEST
        )

    now = timezone.now()
    update_before = now - OPEN_SESSION_LAST_LOGIN_UPDATE_INTERVAL
    User.objects.filter(pk=request.user.pk).filter(
        Q(last_login__isnull=True) | Q(last_login__lt=update_before)
    ).update(last_login=now)
    DailyActivity.objects.get_or_create(
        user=request.user, date=timezone.localdate(now), platform=platform
    )
    return JsonResponse({})


@require_POST
def refresh_token(request: HttpRequest) -> JsonResponse:
    try:
        token_pair = rotate_refresh_token(get_refresh_token(request))
    except InvalidRefreshTokenError:
        return delete_auth_cookies(JsonResponse({}, status=HTTPStatus.UNAUTHORIZED))
    return set_auth_cookies(
        JsonResponse({}), token_pair.access_token, token_pair.refresh_token
    )


@require_POST
def logout(request: HttpRequest) -> JsonResponse:
    revoke_refresh_token(get_refresh_token(request))
    return delete_auth_cookies(JsonResponse({}))


@require_POST
@require_login
@rate_limit(rate=0.5)
def update(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)
    user: User = request.user  # type: ignore
    if (username := payload.get("username")) is not None:
        trimmed_username = username.strip() if isinstance(username, str) else ""
        if not 1 <= len(trimmed_username) <= USERNAME_MAX_LENGTH:
            return JsonResponse(
                {"message": f"名字需為 1 到 {USERNAME_MAX_LENGTH} 個字。"},
                status=HTTPStatus.BAD_REQUEST,
            )
        user.username = trimmed_username
    if (avatar_url := payload.get("avatar_url")) is not None:
        try:
            user.avatar_url = clean_text(avatar_url, AVATAR_URL_MAX_LENGTH) or None
        except NotTextError:
            return JsonResponse(
                {"message": "頭像位置需為文字。"}, status=HTTPStatus.BAD_REQUEST
            )
        except TextTooLongError:
            return JsonResponse(
                {"message": f"頭像位置不能超過 {AVATAR_URL_MAX_LENGTH:,} 個字。"},
                status=HTTPStatus.BAD_REQUEST,
            )
    user.save(update_fields=["username", "avatar_url"])
    return JsonResponse(_serialize_account(user))
