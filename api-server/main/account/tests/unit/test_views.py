import hashlib
import json
from base64 import urlsafe_b64encode
from datetime import UTC, date, datetime, timedelta
from json.decoder import JSONDecodeError
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

import jwt
import pytest
import requests
from django.conf import settings
from django.core import signing
from django.db import IntegrityError
from django.http import HttpRequest, HttpResponse, QueryDict
from django.test import Client
from django.utils import timezone
from google.auth import exceptions as google_auth_exceptions
from redis import Redis

from main.account import (
    ACCESS_COOKIE_NAME,
    OAUTH_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    OAuthOrganization,
)
from main.account.cookies import (
    OAUTH_COOKIE_MAX_AGE,
    OAUTH_COOKIE_PATH,
    OAUTH_COOKIE_SALT,
)
from main.account.models import RefreshToken, User
from main.account.services.tokens import (
    REFRESH_TOKEN_MAX_AGE,
    InvalidRefreshTokenError,
    issue_token_pair,
    rotate_refresh_token,
)
from main.account.views import (
    _GOOGLE_FAILURE_COUNT_KEY,
    GOOGLE_BINDING_FAILED_MESSAGE,
    GOOGLE_LOGIN_FAILED_MESSAGE,
    change_google_binding,
    get_authorization_url,
    google_login,
    logout,
    me,
    open_session,
    refresh_token,
    update,
)
from main.billing.models import (
    BillingProfile,
    Plan,
    StandardWhitelist,
    SubscriptionStatus,
)
from main.billing.services.entitlements import ensure_billing_profile
from main.billing.tests.profiles import create_unsubscribed_profile
from main.core.cache import get_redis_connection
from main.env import Env, env
from main.usage.models import DailyActivity

TAIPEI = ZoneInfo("Asia/Taipei")
LOGIN_REDIRECT_URI = "https://local.taigu.tw/login"
BINDING_REDIRECT_URI = "https://local.taigu.tw/settings/account-binding"


class FakeGoogle:
    def __init__(self) -> None:
        self.token_status = 200
        self.token_error_code = "invalid_grant"  # noqa: S105
        self.token_error: Exception | None = None
        self.verify_error: Exception | None = None
        self.claims = {
            "sub": "google_oauth_id",
            "email": "google@example.com",
            "name": "Google User",
            "picture": "https://example.com/google_avatar.jpg",
        }
        self.token_requests: list[dict[str, str]] = []

    def request(self, method: str, url: str, **kwargs: Any) -> requests.Response:
        self.token_requests.append(kwargs["data"])
        if self.token_error:
            raise self.token_error
        response = requests.Response()
        response.status_code = self.token_status
        if self.token_status == 200:
            body = {
                "access_token": "google_access_token",
                "id_token": "google_id_token",
                "token_type": "Bearer",
                "expires_in": 3599,
            }
        else:
            body = {"error": self.token_error_code, "error_description": "Bad Request"}
        response._content = json.dumps(body).encode()
        response.headers["Content-Type"] = "application/json"
        response.url = url
        response.request = requests.Request(method, url).prepare()
        return response

    def verify_oauth2_token(self, token: str, *args: Any, **kwargs: Any) -> dict:
        if self.verify_error:
            raise self.verify_error
        return self.claims


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    fake = FakeGoogle()

    # requests-oauthlib sends the token request through requests.Session.request.
    monkeypatch.setattr(
        requests.Session,
        "request",
        lambda session, method, url, **kwargs: fake.request(method, url, **kwargs),
    )
    monkeypatch.setattr(
        "main.account.views.id_token.verify_oauth2_token", fake.verify_oauth2_token
    )
    get_redis_connection().delete(_GOOGLE_FAILURE_COUNT_KEY)
    return fake


def _get_google_logs(caplog: pytest.LogCaptureFixture) -> list[tuple[str, type]]:
    return [
        (record.levelname, record.exc_info[0])
        for record in caplog.records
        if record.name == "main.account.views"
    ]


def _start_authorization(redirect_uri: str) -> tuple[str, str]:
    """
    Starts an authorization the way the frontend does, and returns the state that
    Google will bring back and the cookie the browser keeps.
    """
    request = HttpRequest()
    request.method = "GET"
    request.GET = QueryDict(f"redirect_uri={redirect_uri}")
    response = get_authorization_url(request)
    authorization_url = json.loads(response.content)["authorization_url"]
    state = parse_qs(urlparse(authorization_url).query)["state"][0]
    return state, response.cookies[OAUTH_COOKIE_NAME].value


def _make_callback_request(
    redirect_uri: str,
    state: str | None,
    oauth_cookie: str | None,
    code: str = "google_code",
) -> HttpRequest:
    request = HttpRequest()
    request.method = "POST"
    request.POST = {"code": code, "redirect_uri": redirect_uri}
    if state is not None:
        request.POST["state"] = state
    if oauth_cookie is not None:
        request.COOKIES = {OAUTH_COOKIE_NAME: oauth_cookie}
    return request


def _is_oauth_cookie_deleted(response: HttpResponse) -> bool:
    return (
        OAUTH_COOKIE_NAME in response.cookies
        and response.cookies[OAUTH_COOKIE_NAME]["max-age"] == 0
    )


@pytest.mark.django_db
class TestGetAuthorizationUrlView:
    @pytest.mark.scenario("ACCT-R1.1")
    def test_get_authorization_url_stores_state_and_code_verifier_in_cookie(
        self,
    ) -> None:
        request = HttpRequest()
        request.method = "GET"
        request.GET = QueryDict(f"redirect_uri={LOGIN_REDIRECT_URI}")

        response = get_authorization_url(request)

        assert response.status_code == 200
        query = parse_qs(
            urlparse(json.loads(response.content)["authorization_url"]).query
        )
        cookie = response.cookies[OAUTH_COOKIE_NAME]
        assert cookie["httponly"]
        assert cookie["secure"]
        assert cookie["samesite"] == "Strict"
        assert cookie["path"] == OAUTH_COOKIE_PATH
        assert cookie["max-age"] == OAUTH_COOKIE_MAX_AGE
        authorization = signing.loads(cookie.value, salt=OAUTH_COOKIE_SALT)
        assert query["state"] == [authorization["state"]]
        code_challenge = (
            urlsafe_b64encode(
                hashlib.sha256(authorization["code_verifier"].encode()).digest()
            )
            .decode()
            .rstrip("=")
        )
        assert query["code_challenge"] == [code_challenge]
        assert query["code_challenge_method"] == ["S256"]
        assert query["redirect_uri"] == [LOGIN_REDIRECT_URI]

    def test_get_authorization_url_makes_new_state_each_time(self) -> None:
        first_state, _ = _start_authorization(LOGIN_REDIRECT_URI)
        second_state, _ = _start_authorization(LOGIN_REDIRECT_URI)

        assert first_state != second_state

    def test_get_authorization_url_missing_redirect_uri(self) -> None:
        request = HttpRequest()
        request.method = "GET"
        request.GET = QueryDict("")

        response = get_authorization_url(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["message"] == "redirect_uri is required"


@pytest.mark.django_db
class TestGoogleLoginView:
    @pytest.mark.scenario("ACCT-R2.1")
    def test_google_login_success_new_user(self, google: FakeGoogle) -> None:
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 200
        assert ACCESS_COOKIE_NAME in response.cookies
        user = User.objects.get(oauth_id="google_oauth_id")
        assert user.email == "google@example.com"
        assert user.username == "Google User"
        assert user.avatar_url == "https://example.com/google_avatar.jpg"
        assert _is_oauth_cookie_deleted(response)

    def test_google_login_sends_code_verifier_to_google(
        self, google: FakeGoogle
    ) -> None:
        """
        Without the code verifier kept in this browser's cookie, a leaked code
        cannot be exchanged for a token from another browser.
        """
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)
        code_verifier = signing.loads(oauth_cookie, salt=OAUTH_COOKIE_SALT)[
            "code_verifier"
        ]

        google_login(_make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie))

        assert len(google.token_requests) == 1
        assert google.token_requests[0]["code"] == "google_code"
        assert google.token_requests[0]["code_verifier"] == code_verifier

    def test_google_login_success_existing_user(self, google: FakeGoogle) -> None:
        User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="google_oauth_id",
            email="test@example.com",
            username="Test User",
        )
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 200
        assert ACCESS_COOKIE_NAME in response.cookies
        assert User.objects.filter(oauth_id="google_oauth_id").count() == 1

    @pytest.mark.scenario("BILL-R2.6")
    def test_google_login_starts_trial_of_user_registered_before_billing(
        self, google: FakeGoogle, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="google_oauth_id",
            email="test@example.com",
            username="Test User",
        )
        User.objects.filter(pk=user.pk).update(
            date_joined=datetime(2021, 3, 1, tzinfo=TAIPEI)
        )
        login_at = datetime(2026, 10, 21, 10, 0, tzinfo=TAIPEI)
        monkeypatch.setattr("django.utils.timezone.now", lambda: login_at)
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        google_login(_make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie))

        profile = BillingProfile.objects.get(user=user)
        assert profile.subscription_status == SubscriptionStatus.TRIALING
        assert timezone.localdate(profile.trial_ends_at) == date(2026, 11, 21)

    @pytest.mark.scenario("BILL-R2.3")
    def test_google_login_after_trial_ends_keeps_user_unsubscribed(
        self, google: FakeGoogle
    ) -> None:
        user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="google_oauth_id",
            email="test@example.com",
            username="Test User",
        )
        trial_ends_at = create_unsubscribed_profile(user).trial_ends_at
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        google_login(_make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie))

        profile = BillingProfile.objects.get(user=user)
        assert profile.plan == Plan.FREE
        assert profile.subscription_status == SubscriptionStatus.CANCELED
        assert profile.trial_ends_at == trial_ends_at

    def test_google_login_insufficient_data(self) -> None:
        request = HttpRequest()
        request.method = "POST"
        request.POST = {"code": "auth_code"}

        response = google_login(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    def test_google_login_missing_code(self) -> None:
        request = HttpRequest()
        request.method = "POST"
        request.POST = {"redirect_uri": LOGIN_REDIRECT_URI}

        response = google_login(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("ACCT-R12.1")
    def test_google_login_rejects_authorization_started_in_another_browser(
        self, google: FakeGoogle
    ) -> None:
        state, _ = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie=None)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies
        assert google.token_requests == []

    def test_google_login_rejects_request_without_state(
        self, google: FakeGoogle
    ) -> None:
        """A link someone else sends can leave out `state`."""
        _, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, None, oauth_cookie)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert google.token_requests == []

    def test_google_login_rejects_forged_cookie(self, google: FakeGoogle) -> None:
        """The cookie must come from api-server, not from whoever sends the link."""
        forged_cookie = signing.dumps(
            {"state": "forged_state", "code_verifier": "forged_verifier"},
            key="not-the-secret-key",
            salt=OAUTH_COOKIE_SALT,
        )

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, "forged_state", forged_cookie)
        )

        assert response.status_code == 400
        assert google.token_requests == []

    @pytest.mark.scenario("ACCT-R12.3")
    def test_google_login_rejects_authorization_older_than_10_minutes(
        self, google: FakeGoogle
    ) -> None:
        started_at = datetime.now(UTC).timestamp() - OAUTH_COOKIE_MAX_AGE - 1
        with patch("django.core.signing.time.time", return_value=started_at):
            state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies

    def test_google_login_accepts_authorization_just_under_10_minutes(
        self, google: FakeGoogle
    ) -> None:
        started_at = datetime.now(UTC).timestamp() - OAUTH_COOKIE_MAX_AGE + 5
        with patch("django.core.signing.time.time", return_value=started_at):
            state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 200
        assert ACCESS_COOKIE_NAME in response.cookies

    @pytest.mark.scenario("ACCT-R12.4")
    def test_google_login_accepts_only_latest_authorization(
        self, google: FakeGoogle
    ) -> None:
        tab_a_state, _ = _start_authorization(LOGIN_REDIRECT_URI)

        # Tab B's cookie replaces tab A's in the same browser.
        tab_b_state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        tab_a_response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, tab_a_state, oauth_cookie)
        )
        tab_b_response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, tab_b_state, oauth_cookie)
        )

        assert tab_a_response.status_code == 400
        assert (
            json.loads(tab_a_response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        )
        assert ACCESS_COOKIE_NAME not in tab_a_response.cookies
        assert OAUTH_COOKIE_NAME not in tab_a_response.cookies
        assert tab_b_response.status_code == 200
        assert ACCESS_COOKIE_NAME in tab_b_response.cookies

    @pytest.mark.scenario("ACCT-R13.1")
    def test_google_login_when_google_rejects_code(self, google: FakeGoogle) -> None:
        google.token_status = 400
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(
                LOGIN_REDIRECT_URI, state, oauth_cookie, code="modified_code"
            )
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies

        # The callback URL counts as processed even though its code was modified.
        assert _is_oauth_cookie_deleted(response)

    @pytest.mark.scenario("ACCT-R13.3")
    @pytest.mark.parametrize(
        "error_setup",
        [
            {"token_error": requests.ConnectionError("Connection refused")},
            {"token_error": requests.Timeout("Read timed out")},
            {"token_status": 503},
            {"verify_error": google_auth_exceptions.TransportError("No certs")},
        ],
        ids=["connection-error", "timeout", "server-error", "certs-unreachable"],
    )
    def test_google_login_when_google_is_unreachable(
        self, google: FakeGoogle, error_setup: dict[str, Any]
    ) -> None:
        for name, value in error_setup.items():
            setattr(google, name, value)
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 502
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies
        assert _is_oauth_cookie_deleted(response)

    def test_only_failures_in_a_row_to_reach_google_log_an_error(
        self, google: FakeGoogle, caplog: pytest.LogCaptureFixture
    ) -> None:
        def log_in(token_error: Exception | None) -> None:
            google.token_error = token_error
            state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)
            google_login(
                _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
            )

        timeout = requests.Timeout("Read timed out")
        for token_error in (timeout, timeout, None, timeout, timeout, timeout):
            log_in(token_error)

        assert _get_google_logs(caplog) == [
            *[("WARNING", requests.Timeout)] * 4,
            ("ERROR", requests.Timeout),
        ]
        # Otherwise failures weeks apart would count as in a row.
        assert 0 < get_redis_connection().ttl(_GOOGLE_FAILURE_COUNT_KEY) <= 86400

    @pytest.mark.parametrize(
        ("token_error", "status"), [(None, 200), (requests.Timeout("Timed out"), 502)]
    )
    def test_google_login_does_not_need_redis(
        self,
        google: FakeGoogle,
        monkeypatch: pytest.MonkeyPatch,
        token_error: Exception | None,
        status: int,
    ) -> None:
        """Redis only counts the failures, to choose the level of their log."""
        monkeypatch.setattr(
            "main.account.views.get_redis_connection", lambda: Redis(port=1)
        )
        google.token_error = token_error
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == status

    @pytest.mark.parametrize(
        "verify_error",
        [
            ValueError("Token used too late"),
            google_auth_exceptions.GoogleAuthError("Wrong issuer"),
        ],
        ids=["invalid-token", "wrong-issuer"],
    )
    def test_google_login_when_id_token_cannot_be_verified(
        self,
        google: FakeGoogle,
        verify_error: Exception,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        google.verify_error = verify_error
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_LOGIN_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies
        assert _get_google_logs(caplog) == [("ERROR", type(verify_error))]

    def test_google_login_raises_when_client_is_misconfigured(
        self, google: FakeGoogle
    ) -> None:
        """
        A wrong client secret breaks every login, so it must surface as a server
        error instead of a message asking the user to log in again.
        """
        google.token_status = 401
        google.token_error_code = "invalid_client"  # noqa: S105
        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)

        with pytest.raises(Exception, match="invalid_client"):
            google_login(
                _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
            )


@pytest.mark.django_db
class TestDevLoginView:
    def test_dev_login_creates_test_account_with_trial_and_logs_in(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(env, "ENV", Env.DEV)

        response = Client().post("/api/account/dev-login")

        assert response.status_code == 200
        assert ACCESS_COOKIE_NAME in response.cookies
        assert REFRESH_COOKIE_NAME in response.cookies
        user = User.objects.get(
            oauth_org=OAuthOrganization.GOOGLE, oauth_id="dev-test-account"
        )
        assert user.email == "test@local.taigu.tw"
        assert (
            BillingProfile.objects.get(user=user).subscription_status
            == SubscriptionStatus.TRIALING
        )

    def test_dev_login_reuses_test_account(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Data recorded while testing must still be there at the next login."""
        monkeypatch.setattr(env, "ENV", Env.DEV)

        Client().post("/api/account/dev-login")
        response = Client().post("/api/account/dev-login")

        assert response.status_code == 200
        assert User.objects.filter(oauth_id="dev-test-account").count() == 1

    def test_dev_login_checks_csrf_in_dev(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """Another site must not be able to log a dev browser in as the test account."""
        monkeypatch.setattr(env, "ENV", Env.DEV)

        response = Client(enforce_csrf_checks=True).post("/api/account/dev-login")

        assert response.status_code == 403
        assert ACCESS_COOKIE_NAME not in response.cookies

    @pytest.mark.parametrize("method", ["get", "post"])
    def test_dev_login_is_not_found_outside_dev(
        self, monkeypatch: pytest.MonkeyPatch, method: str
    ) -> None:
        """
        Anyone can send this request straight to the prod backend, so the backend
        alone must refuse to log in without Google there.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)

        response = getattr(Client(enforce_csrf_checks=True), method)(
            "/api/account/dev-login"
        )

        assert response.status_code == 404
        assert ACCESS_COOKIE_NAME not in response.cookies
        assert not User.objects.filter(oauth_id="dev-test-account").exists()


@pytest.mark.django_db
class TestChangeGoogleBindingView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="original_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    def _make_request(
        self,
        user: User,
        state: str | None,
        oauth_cookie: str | None,
        code: str = "google_code",
    ) -> HttpRequest:
        request = _make_callback_request(
            BINDING_REDIRECT_URI, state, oauth_cookie, code=code
        )
        request.user = user
        request.COOKIES[REFRESH_COOKIE_NAME] = issue_token_pair(user).refresh_token
        return request

    def _assert_binding_unchanged(self, user: User) -> None:
        user.refresh_from_db()
        assert user.oauth_id == "original_oauth_id"
        assert user.email == "test@example.com"

    @pytest.mark.scenario("ACCT-R11.1")
    def test_change_google_binding_success(
        self, google: FakeGoogle, user: User
    ) -> None:
        state, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(self._make_request(user, state, oauth_cookie))

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["id"] == str(user.id)
        assert data["email"] == "google@example.com"
        assert data["username"] == "Google User"
        assert data["avatar_url"] == "https://example.com/google_avatar.jpg"
        assert data["subscription"] == {
            "plan": "standard",
            "market_refresh_interval_seconds": 30,
        }
        assert ACCESS_COOKIE_NAME in response.cookies
        assert _is_oauth_cookie_deleted(response)
        user.refresh_from_db()
        assert user.oauth_id == "google_oauth_id"

        state, oauth_cookie = _start_authorization(LOGIN_REDIRECT_URI)
        login_response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, oauth_cookie)
        )
        browser = Client()
        browser.cookies[ACCESS_COOKIE_NAME] = login_response.cookies[
            ACCESS_COOKIE_NAME
        ].value
        assert browser.get("/api/account/me").json()["id"] == str(user.id)

    @pytest.mark.scenario("ADMIN-R2.5")
    def test_change_google_binding_keeps_superuser(
        self, google: FakeGoogle, user: User
    ) -> None:
        user.is_superuser = True
        user.save()
        state, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(self._make_request(user, state, oauth_cookie))
        browser = Client()
        browser.cookies[ACCESS_COOKIE_NAME] = response.cookies[ACCESS_COOKIE_NAME].value

        assert response.status_code == 200
        assert json.loads(response.content)["is_superuser"] is True
        assert browser.get("/api/admin/usage").status_code == 200

    @pytest.mark.scenario("ACCT-R11.2")
    def test_change_google_binding_already_bound(
        self, google: FakeGoogle, user: User
    ) -> None:
        User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="google_oauth_id",
            email="existing@example.com",
            username="Existing User",
        )
        state, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)
        request = self._make_request(user, state, oauth_cookie)
        before_tokens = list(RefreshToken.objects.values())
        before_username, before_avatar = user.username, user.avatar_url
        response = change_google_binding(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert (
            data["message"] == "這個 Google 帳號已綁定其他 Taigu 帳號，請選擇其他帳號。"
        )
        self._assert_binding_unchanged(user)
        assert user.username == before_username
        assert user.avatar_url == before_avatar
        assert list(RefreshToken.objects.values()) == before_tokens

    @pytest.mark.scenario("BILL-R25.3")
    def test_change_google_binding_keeps_user_on_standard_whitelist(
        self, google: FakeGoogle, user: User
    ) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.FREE,
            subscription_status=SubscriptionStatus.CANCELED,
            trial_started_at=timezone.now() - timedelta(days=40),
            trial_ends_at=timezone.now() - timedelta(days=9),
        )
        StandardWhitelist.objects.create(user=user)
        state, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(self._make_request(user, state, oauth_cookie))

        assert response.status_code == 200
        assert json.loads(response.content)["subscription"]["plan"] == "standard"
        assert StandardWhitelist.objects.filter(user=user).exists()

    def test_change_google_binding_insufficient_data(self, user: User) -> None:
        request = HttpRequest()
        request.user = user
        request.method = "POST"
        request.POST = {"code": "auth_code"}

        response = change_google_binding(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("ACCT-R12.2")
    def test_change_google_binding_rejects_authorization_started_in_another_browser(
        self, google: FakeGoogle, user: User
    ) -> None:
        state, _ = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(
            self._make_request(user, state, oauth_cookie=None)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_BINDING_FAILED_MESSAGE
        assert ACCESS_COOKIE_NAME not in response.cookies
        assert google.token_requests == []
        self._assert_binding_unchanged(user)

    @pytest.mark.scenario("ACCT-R13.2")
    def test_change_google_binding_when_google_rejects_code(
        self, google: FakeGoogle, user: User
    ) -> None:
        google.token_status = 400
        state, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(
            self._make_request(user, state, oauth_cookie, code="modified_code")
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_BINDING_FAILED_MESSAGE
        assert _is_oauth_cookie_deleted(response)
        self._assert_binding_unchanged(user)

    @pytest.mark.scenario("ACCT-R13.5")
    def test_change_google_binding_checks_state_before_already_bound(
        self, google: FakeGoogle, user: User
    ) -> None:
        google.claims["sub"] = user.oauth_id
        tab_a_state, _ = _start_authorization(BINDING_REDIRECT_URI)
        _, oauth_cookie = _start_authorization(BINDING_REDIRECT_URI)

        response = change_google_binding(
            self._make_request(user, tab_a_state, oauth_cookie)
        )

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == GOOGLE_BINDING_FAILED_MESSAGE
        self._assert_binding_unchanged(user)

    @pytest.mark.scenario("ACCT-R12.6")
    def test_change_google_binding_after_access_token_expired(
        self, google: FakeGoogle, user: User
    ) -> None:
        browser = Client()
        browser.cookies[REFRESH_COOKIE_NAME] = issue_token_pair(user).refresh_token
        browser.cookies[ACCESS_COOKIE_NAME] = jwt.encode(
            {"id": str(user.id), "exp": int(datetime.now(UTC).timestamp()) - 60},
            settings.SECRET_KEY,
            algorithm=settings.JWT_ALGORITHM,
        )
        response = browser.get(
            "/api/account/authorization-url", {"redirect_uri": BINDING_REDIRECT_URI}
        )
        state = parse_qs(
            urlparse(json.loads(response.content)["authorization_url"]).query
        )["state"][0]
        callback_data = {
            "code": "google_code",
            "state": state,
            "redirect_uri": BINDING_REDIRECT_URI,
        }

        # Someone else's request without login, right before the user comes back.
        Client().post("/api/account/change-binding", callback_data)

        expired_response = browser.post("/api/account/change-binding", callback_data)
        browser.post("/api/account/refresh-token")
        retried_response = browser.post("/api/account/change-binding", callback_data)

        assert expired_response.status_code == 401
        assert OAUTH_COOKIE_NAME not in expired_response.cookies
        assert retried_response.status_code == 200
        assert json.loads(retried_response.content)["email"] == "google@example.com"
        user.refresh_from_db()
        assert user.oauth_id == "google_oauth_id"


@pytest.mark.django_db
class TestMeView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
            avatar_url="https://example.com/avatar.jpg",
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = HttpRequest()
        request.user = user
        return request

    @pytest.mark.scenario("MKT-R11.1")
    def test_me_success(self, request_obj: HttpRequest) -> None:
        request_obj.method = "GET"
        response = me(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["id"] == str(request_obj.user.id)
        assert data["username"] == "Test User"
        assert data["email"] == "test@example.com"
        assert data["avatar_url"] == "https://example.com/avatar.jpg"
        assert data["subscription"] == {
            "plan": "standard",
            "market_refresh_interval_seconds": 30,
        }

    def test_me_tells_whether_user_is_superuser(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "GET"
        before = json.loads(me(request_obj).content)
        user.is_superuser = True
        user.save()
        after = json.loads(me(request_obj).content)

        assert before["is_superuser"] is False
        assert after["is_superuser"] is True

    @pytest.mark.scenario("ACCT-R9.3")
    def test_me_without_avatar(self, request_obj: HttpRequest, user: User) -> None:
        user.avatar_url = None
        user.save()

        request_obj.method = "GET"
        response = me(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["avatar_url"] is None


@pytest.mark.django_db
class TestOpenSessionView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = HttpRequest()
        request.user = user
        request.method = "POST"
        request.POST = QueryDict("platform=web")
        return request

    def test_open_session_sets_last_login_when_empty(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        response = open_session(request_obj)

        assert response.status_code == 200
        user.refresh_from_db()
        assert user.last_login is not None

    def test_open_session_updates_old_last_login(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        old_last_login = timezone.now() - timedelta(minutes=16)
        user.last_login = old_last_login
        user.save()

        response = open_session(request_obj)

        assert response.status_code == 200
        user.refresh_from_db()
        assert user.last_login is not None
        assert user.last_login > old_last_login

    def test_open_session_keeps_recent_last_login(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        recent_last_login = timezone.now() - timedelta(minutes=4)
        user.last_login = recent_last_login
        user.save()

        response = open_session(request_obj)

        assert response.status_code == 200
        user.refresh_from_db()
        assert user.last_login == recent_last_login

    def _open_session_at(
        self,
        request: HttpRequest,
        monkeypatch: pytest.MonkeyPatch,
        now: datetime,
        platform: str | None,
    ) -> HttpResponse:
        monkeypatch.setattr("main.account.views.timezone.now", lambda: now)
        request.POST = QueryDict("" if platform is None else f"platform={platform}")
        return open_session(request)

    def _get_activities(self, user: User) -> list[tuple[date, str | None]]:
        return list(
            DailyActivity.objects.filter(user=user)
            .order_by("date", "platform")
            .values_list("date", "platform")
        )

    @pytest.mark.scenario("USAGE-R1.1")
    def test_open_session_records_web_usage(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        response = self._open_session_at(
            request_obj, monkeypatch, datetime(2026, 10, 24, 9, 0, tzinfo=TAIPEI), "web"
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [(date(2026, 10, 24), "web")]

    @pytest.mark.scenario("USAGE-R1.2")
    def test_open_session_records_pwa_usage(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        response = self._open_session_at(
            request_obj, monkeypatch, datetime(2026, 10, 24, 9, 0, tzinfo=TAIPEI), "pwa"
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [(date(2026, 10, 24), "pwa")]

    @pytest.mark.scenario("USAGE-R1.5")
    def test_open_session_twice_on_one_day_keeps_one_record(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        self._open_session_at(
            request_obj, monkeypatch, datetime(2026, 10, 24, 9, 0, tzinfo=TAIPEI), "web"
        )
        response = self._open_session_at(
            request_obj,
            monkeypatch,
            datetime(2026, 10, 24, 21, 0, tzinfo=TAIPEI),
            "web",
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [(date(2026, 10, 24), "web")]

    @pytest.mark.scenario("USAGE-R1.6")
    def test_open_session_on_two_platforms_keeps_one_record_each(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        self._open_session_at(
            request_obj, monkeypatch, datetime(2026, 10, 24, 9, 0, tzinfo=TAIPEI), "web"
        )
        response = self._open_session_at(
            request_obj,
            monkeypatch,
            datetime(2026, 10, 24, 21, 0, tzinfo=TAIPEI),
            "pwa",
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [
            (date(2026, 10, 24), "pwa"),
            (date(2026, 10, 24), "web"),
        ]

    @pytest.mark.scenario("USAGE-R1.7", "USAGE-R1.8")
    def test_open_session_after_midnight_records_the_new_day(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        self._open_session_at(
            request_obj,
            monkeypatch,
            datetime(2026, 10, 24, 23, 50, tzinfo=TAIPEI),
            "web",
        )
        response = self._open_session_at(
            request_obj,
            monkeypatch,
            datetime(2026, 10, 25, 0, 10, tzinfo=TAIPEI),
            "web",
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [
            (date(2026, 10, 24), "web"),
            (date(2026, 10, 25), "web"),
        ]

    @pytest.mark.scenario("USAGE-R1.9")
    def test_open_session_uses_taiwan_date(
        self, request_obj: HttpRequest, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        response = self._open_session_at(
            request_obj, monkeypatch, datetime(2026, 10, 24, 23, 30, tzinfo=UTC), "web"
        )

        assert response.status_code == 200
        assert self._get_activities(user) == [(date(2026, 10, 25), "web")]

    @pytest.mark.parametrize("platform", ["ios", "", None])
    def test_open_session_rejects_missing_or_unknown_platform(
        self,
        request_obj: HttpRequest,
        user: User,
        monkeypatch: pytest.MonkeyPatch,
        platform: str | None,
    ) -> None:
        response = self._open_session_at(
            request_obj,
            monkeypatch,
            datetime(2026, 10, 24, 9, 0, tzinfo=TAIPEI),
            platform,
        )

        assert response.status_code == 400
        assert self._get_activities(user) == []


@pytest.mark.django_db
class TestLogoutView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = HttpRequest()
        request.user = user
        return request

    def test_logout_success(self, request_obj: HttpRequest) -> None:
        request_obj.method = "POST"
        response = logout(request_obj)

        assert response.status_code == 200
        assert response.cookies[ACCESS_COOKIE_NAME].value == ""


@pytest.mark.django_db
class TestRefreshView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    @pytest.mark.scenario("ACCT-R5.1")
    def test_refresh_rotates_browser_tokens(self, user: User) -> None:
        """
        The refresh cookie must outlive the browser, so that reopening it keeps the
        login without logging in again.
        """
        request = HttpRequest()
        request.method = "POST"
        request.COOKIES = {REFRESH_COOKIE_NAME: issue_token_pair(user).refresh_token}

        response = refresh_token(request)

        assert response.status_code == 200
        assert ACCESS_COOKIE_NAME in response.cookies
        assert response.cookies[REFRESH_COOKIE_NAME]["max-age"] == REFRESH_TOKEN_MAX_AGE

    def test_refresh_rejects_missing_refresh_token(self) -> None:
        request = HttpRequest()
        request.method = "POST"
        request.COOKIES = {}

        response = refresh_token(request)

        assert response.status_code == 401
        assert response.cookies[ACCESS_COOKIE_NAME].value == ""
        assert response.cookies[REFRESH_COOKIE_NAME].value == ""


@pytest.mark.django_db
class TestUpdateView:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
            avatar_url="https://example.com/avatar.jpg",
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = HttpRequest()
        request.user = user
        return request

    def test_update_username_success(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        body_data = json.dumps({"username": "New Username"}).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["username"] == "New Username"
        assert data["email"] == "test@example.com"
        assert data["avatar_url"] == "https://example.com/avatar.jpg"
        assert data["subscription"] == {
            "plan": "standard",
            "market_refresh_interval_seconds": 30,
        }

        user.refresh_from_db()
        assert user.username == "New Username"

    @pytest.mark.scenario("ACCT-R9.2")
    def test_update_avatar_url_success(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        body_data = json.dumps(
            {"avatar_url": "https://example.com/new_avatar.jpg"}
        ).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["avatar_url"] == "https://example.com/new_avatar.jpg"

        user.refresh_from_db()
        assert user.avatar_url == "https://example.com/new_avatar.jpg"

    @pytest.mark.scenario("ACCT-R9.3")
    def test_update_avatar_url_to_empty(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        body_data = json.dumps({"avatar_url": ""}).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["avatar_url"] is None

        user.refresh_from_db()
        assert user.avatar_url is None

    @pytest.mark.parametrize(
        ("submitted", "saved"),
        [
            pytest.param(
                " https://example.com/new_avatar.jpg ",
                "https://example.com/new_avatar.jpg",
                marks=pytest.mark.scenario("ACCT-R9.5"),
            ),
            pytest.param("  ", None, marks=pytest.mark.scenario("ACCT-R9.3")),
        ],
    )
    def test_update_strips_the_avatar_url(
        self, request_obj: HttpRequest, user: User, submitted: str, saved: str | None
    ) -> None:
        request_obj.method = "POST"
        request_obj._body = json.dumps({"avatar_url": submitted}).encode()

        assert update(request_obj).status_code == 200
        user.refresh_from_db()
        assert user.avatar_url == saved

    @pytest.mark.scenario("ACCT-R9.10")
    def test_update_rejects_an_avatar_url_over_2048_characters(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        avatar_url = "https://example.com/".ljust(2049, "a")
        request_obj._body = json.dumps(
            {"username": "New Name", "avatar_url": avatar_url}
        ).encode()

        response = update(request_obj)

        assert response.status_code == 400
        assert json.loads(response.content) == {
            "message": "頭像位置不能超過 2,048 個字。"
        }
        user.refresh_from_db()
        assert user.username == "Test User"
        assert user.avatar_url == "https://example.com/avatar.jpg"

    def test_update_rejects_an_avatar_url_that_is_not_text(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        request_obj._body = json.dumps({"avatar_url": 123}).encode()

        response = update(request_obj)

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "頭像位置需為文字。"}
        user.refresh_from_db()
        assert user.avatar_url == "https://example.com/avatar.jpg"

    @pytest.mark.scenario("ACCT-R9.13")
    def test_update_accepts_an_avatar_url_of_2048_characters(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        avatar_url = "https://example.com/".ljust(2048, "圖")
        request_obj._body = json.dumps({"avatar_url": avatar_url}).encode()

        assert update(request_obj).status_code == 200
        user.refresh_from_db()
        assert user.avatar_url == avatar_url

    def test_update_multiple_fields(self, request_obj: HttpRequest, user: User) -> None:
        request_obj.method = "POST"
        body_data = json.dumps(
            {
                "username": "New Username",
                "avatar_url": "https://example.com/new_avatar.jpg",
            }
        ).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["username"] == "New Username"
        assert data["avatar_url"] == "https://example.com/new_avatar.jpg"

        user.refresh_from_db()
        assert user.username == "New Username"
        assert user.avatar_url == "https://example.com/new_avatar.jpg"

    def test_update_keeps_a_google_account_bound_during_the_request(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        User.objects.filter(pk=user.pk).update(
            oauth_id="new_oauth_id", email="new@example.com"
        )
        request_obj.method = "POST"
        request_obj._body = json.dumps({"username": "New Username"}).encode()

        response = update(request_obj)

        assert response.status_code == 200
        user.refresh_from_db()
        assert user.username == "New Username"
        assert user.oauth_id == "new_oauth_id"
        assert user.email == "new@example.com"

    def test_update_no_fields(self, request_obj: HttpRequest) -> None:
        request_obj.method = "POST"
        body_data = json.dumps({}).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["username"] == "Test User"
        assert data["email"] == "test@example.com"
        assert data["avatar_url"] == "https://example.com/avatar.jpg"

    def test_update_invalid_json(self, request_obj: HttpRequest) -> None:
        request_obj.method = "POST"
        request_obj._body = b"invalid json"

        with pytest.raises(JSONDecodeError):
            update(request_obj)

    def test_update_unsupported_field(
        self, request_obj: HttpRequest, user: User
    ) -> None:
        request_obj.method = "POST"
        body_data = json.dumps({"email": "new@example.com"}).encode()
        request_obj._body = body_data

        response = update(request_obj)

        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["email"] == "test@example.com"

        user.refresh_from_db()
        assert user.email == "test@example.com"


@pytest.mark.django_db
class TestLoginAccountFixes:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="original_oauth_id",
            email="original@example.com",
            username="Original Name",
            avatar_url="https://example.com/original.png",
        )

    def _make_browser(self, user: User, *, csrf: bool = False) -> Client:
        browser = Client(enforce_csrf_checks=csrf)
        tokens = issue_token_pair(user)
        browser.cookies[ACCESS_COOKIE_NAME] = tokens.access_token
        browser.cookies[REFRESH_COOKIE_NAME] = tokens.refresh_token
        return browser

    def _bind(self, browser: Client) -> HttpResponse:
        response = browser.get(
            "/api/account/authorization-url", {"redirect_uri": BINDING_REDIRECT_URI}
        )
        state = parse_qs(urlparse(response.json()["authorization_url"]).query)["state"][
            0
        ]
        return browser.post(
            "/api/account/change-binding",
            {
                "code": "google_code",
                "state": state,
                "redirect_uri": BINDING_REDIRECT_URI,
            },
        )

    @pytest.mark.scenario(
        "ACCT-R9.5", "ACCT-R9.6", "ACCT-R9.7", "ACCT-R9.8", "ACCT-R9.9"
    )
    @pytest.mark.parametrize(
        "name", [" 小明 ", "", " \t\n ", "字" * 65, "字", "😀" * 64, "😀" * 65, 123]
    )
    def test_validates_name_before_saving_any_profile_field(
        self, user: User, name: object
    ) -> None:
        """An invalid name must not partially save a simultaneously edited avatar."""
        browser = self._make_browser(user)
        response = browser.post(
            "/api/account/update",
            json.dumps({"username": name, "avatar_url": "https://example.com/new.png"}),
            content_type="application/json",
        )
        user.refresh_from_db()
        valid = isinstance(name, str) and 1 <= len(name.strip()) <= 64
        assert response.status_code == (200 if valid else 400)
        if valid:
            assert user.username == name.strip()
            assert user.avatar_url == "https://example.com/new.png"
        else:
            assert response.json()["message"] == "名字需為 1 到 64 個字。"
            assert user.username == "Original Name"
            assert user.avatar_url == "https://example.com/original.png"

    @pytest.mark.scenario("ACCT-R15.1", "ACCT-R15.2", "ACCT-R15.3", "ACCT-R15.4")
    @pytest.mark.parametrize("binding", [False, True])
    @pytest.mark.parametrize("name", [None, "", "   ", "😀" * 65, "😀" * 64])
    @pytest.mark.parametrize("picture", [None, ""])
    def test_optional_google_profile(
        self,
        google: FakeGoogle,
        user: User,
        binding: bool,
        name: str | None,
        picture: str | None,
    ) -> None:
        """Missing profile display fields must not reject a verified Google identity."""
        if name is None:
            google.claims.pop("name")
        else:
            google.claims["name"] = name
        if picture is None:
            google.claims.pop("picture")
        else:
            google.claims["picture"] = picture
        browser = self._make_browser(user) if binding else Client()
        if binding:
            response = self._bind(browser)
            profile = User.objects.get(pk=user.pk)
        else:
            state, cookie = _start_authorization(LOGIN_REDIRECT_URI)
            response = google_login(
                _make_callback_request(LOGIN_REDIRECT_URI, state, cookie)
            )
            profile = User.objects.get(oauth_id=google.claims["sub"])
        assert response.status_code == 200
        assert profile.username == (name[:64] if name and name.strip() else "使用者")
        assert profile.avatar_url is None

    @pytest.mark.scenario("ACCT-R2.2")
    @pytest.mark.parametrize("google_has_profile", [True, False])
    def test_existing_google_login_keeps_custom_profile(
        self, google: FakeGoogle, user: User, google_has_profile: bool
    ) -> None:
        google.claims["sub"] = user.oauth_id
        if not google_has_profile:
            google.claims.pop("name")
            google.claims.pop("picture")
        state, cookie = _start_authorization(LOGIN_REDIRECT_URI)
        response = google_login(
            _make_callback_request(LOGIN_REDIRECT_URI, state, cookie)
        )
        user.refresh_from_db()
        assert response.status_code == 200
        assert user.username == "Original Name"
        assert user.avatar_url == "https://example.com/original.png"

    @pytest.mark.scenario("ACCT-R11.3")
    def test_binding_current_google_identity_is_explicit_noop(
        self, google: FakeGoogle, user: User
    ) -> None:
        google.claims["sub"] = user.oauth_id
        browser = self._make_browser(user)
        token = browser.cookies[REFRESH_COOKIE_NAME].value
        before = list(RefreshToken.objects.values())
        response = self._bind(browser)
        user.refresh_from_db()
        assert response.status_code == 400
        assert response.json() == {
            "code": "GOOGLE_ALREADY_BOUND",
            "message": "目前已綁定這個 Google 帳號，無需更換。",
        }
        assert browser.cookies[REFRESH_COOKIE_NAME].value == token
        assert list(RefreshToken.objects.values()) == before
        assert user.username == "Original Name"
        assert user.avatar_url == "https://example.com/original.png"

    @pytest.mark.scenario("ACCT-R11.4", "ACCT-R11.6", "BILL-R2.5")
    def test_binding_replaces_only_current_family_and_keeps_the_trial(
        self, google: FakeGoogle, user: User
    ) -> None:
        browser = self._make_browser(user)
        other_browser = self._make_browser(user)
        old_token = browser.cookies[REFRESH_COOKIE_NAME].value
        old_family = RefreshToken.objects.get(
            token_hash=hashlib.sha256(old_token.encode()).hexdigest()
        )
        profile = ensure_billing_profile(user)
        trial_deadline = profile.trial_ends_at
        response = self._bind(browser)
        assert response.status_code == 200
        new_token = browser.cookies[REFRESH_COOKIE_NAME].value
        new_family = RefreshToken.objects.get(
            token_hash=hashlib.sha256(new_token.encode()).hexdigest()
        )
        old_family.refresh_from_db()
        assert old_family.revoked_at is not None
        assert new_family.family_id != old_family.family_id
        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token(old_token)
        assert rotate_refresh_token(new_token)
        assert other_browser.post("/api/account/refresh-token").status_code == 200
        assert other_browser.get("/api/account/me").status_code == 200
        profile.refresh_from_db()
        assert profile.trial_ends_at == trial_deadline

    @pytest.mark.scenario("ACCT-R6.1")
    def test_binding_with_a_replaced_refresh_token_ends_the_login(
        self, google: FakeGoogle, user: User
    ) -> None:
        browser = self._make_browser(user)
        other_browser = self._make_browser(user)
        replacement = rotate_refresh_token(browser.cookies[REFRESH_COOKIE_NAME].value)

        response = self._bind(browser)

        assert response.status_code == 401
        user.refresh_from_db()
        assert user.oauth_id == "original_oauth_id"
        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token(replacement.refresh_token)
        assert other_browser.post("/api/account/refresh-token").status_code == 200

    def test_binding_rolls_back_tokens_if_saving_identity_fails(
        self, google: FakeGoogle, user: User
    ) -> None:
        browser = self._make_browser(user)
        before = list(RefreshToken.objects.values())
        with (
            patch.object(User, "save", side_effect=RuntimeError("write failed")),
            pytest.raises(RuntimeError, match="write failed"),
        ):
            self._bind(browser)
        assert list(RefreshToken.objects.values()) == before
        user.refresh_from_db()
        assert user.oauth_id == "original_oauth_id"

    @pytest.mark.scenario("ACCT-R11.2")
    @pytest.mark.parametrize("same_email", [False, True])
    def test_binding_race_returns_conflict_and_rolls_back_tokens(
        self, google: FakeGoogle, user: User, same_email: bool
    ) -> None:
        """A competing binding must preserve the losing account and its login."""
        User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id=google.claims["sub"],
            email=google.claims["email"] if same_email else "competing@example.com",
        )
        browser = self._make_browser(user)
        before_tokens = list(RefreshToken.objects.values())
        before_cookies = browser.cookies.copy()
        competing_users = User.objects.filter(
            oauth_org=OAuthOrganization.GOOGLE, oauth_id=google.claims["sub"]
        )
        with (
            patch.object(User.objects, "filter", return_value=competing_users),
            patch.object(competing_users, "exists", return_value=False),
        ):
            response = self._bind(browser)

        assert response.status_code == 400
        assert response.json() == {
            "message": "這個 Google 帳號已綁定其他 Taigu 帳號，請選擇其他帳號。"
        }
        user.refresh_from_db()
        assert user.oauth_id == "original_oauth_id"
        assert user.email == "original@example.com"
        assert user.username == "Original Name"
        assert user.avatar_url == "https://example.com/original.png"
        assert list(RefreshToken.objects.values()) == before_tokens
        for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME):
            assert browser.cookies[name].value == before_cookies[name].value

    def test_binding_does_not_mask_email_uniqueness_errors(
        self, google: FakeGoogle, user: User
    ) -> None:
        """An email conflict must not be reported as an OAuth identity conflict."""
        User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="different_google_identity",
            email=google.claims["email"],
        )
        browser = self._make_browser(user)
        before_tokens = list(RefreshToken.objects.values())

        with pytest.raises(IntegrityError):
            self._bind(browser)

        user.refresh_from_db()
        assert user.oauth_id == "original_oauth_id"
        assert user.email == "original@example.com"
        assert list(RefreshToken.objects.values()) == before_tokens

    @pytest.mark.scenario("BILL-R2.4")
    def test_old_google_identity_gets_a_separate_trial(
        self, google: FakeGoogle, user: User
    ) -> None:
        profile = ensure_billing_profile(user)
        profile.trial_started_at = timezone.now() - timedelta(days=40)
        profile.trial_ends_at = timezone.now() - timedelta(days=9)
        profile.save()
        trial_deadline = profile.trial_ends_at
        browser = self._make_browser(user)
        assert self._bind(browser).status_code == 200
        google.claims["sub"] = "original_oauth_id"
        google.claims["email"] = "original@example.com"
        state, cookie = _start_authorization(LOGIN_REDIRECT_URI)
        assert (
            google_login(
                _make_callback_request(LOGIN_REDIRECT_URI, state, cookie)
            ).status_code
            == 200
        )
        new_user = User.objects.get(oauth_id="original_oauth_id")
        assert new_user.pk != user.pk
        new_profile = BillingProfile.objects.get(user=new_user)
        assert new_profile.trial_ends_at - new_profile.trial_started_at == timedelta(
            days=31
        )
        profile.refresh_from_db()
        assert profile.trial_ends_at == trial_deadline

    @pytest.mark.scenario("ACCT-R6.2")
    def test_session_probes_do_not_consume_account_read_quota(self, user: User) -> None:
        """Waiting tabs must not spend the quota that the original reads need."""
        browser = self._make_browser(user)
        with patch(
            "main.core.decorators.rate_limit.LUA_SCRIPT", return_value=0
        ) as limiter:
            for _ in range(8):
                response = browser.get("/api/account/me", {"check_session": "1"})
                assert response.status_code == 200
                assert response.json() == {}
            limiter.assert_not_called()
            assert browser.get("/api/account/me").status_code == 429
            limiter.assert_called_once()
        assert (
            Client().get("/api/account/me", {"check_session": "1"}).status_code == 401
        )
