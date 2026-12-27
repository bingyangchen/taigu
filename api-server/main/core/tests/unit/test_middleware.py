import json
from datetime import date

import pytest
from django.conf import settings as django_settings
from django.http import HttpResponse
from django.test import Client
from pytest_django.fixtures import SettingsWrapper

from main.account import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, OAuthOrganization
from main.account.models import RefreshToken, User
from main.account.services.tokens import issue_token_pair
from main.market import Market
from main.market.models import Security
from main.trade_record.models import TradeRecord

ORIGIN = django_settings.CORS_ALLOWED_ORIGINS[0]


def _make_accept(version: str) -> str:
    return f"application/json; version={version}"


def _assert_rejected(response: HttpResponse) -> None:
    assert response.status_code == 406
    assert json.loads(response.content) == {
        "message": "Taigu 已更新到新版，請換頁或重新整理後再試一次。",
        "code": "FRONTEND_TOO_OLD",
    }


@pytest.fixture
def user() -> User:
    return User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="test_oauth_id",
        email="test@example.com",
        username="Test User",
    )


@pytest.fixture
def browser(user: User) -> Client:
    browser = Client()
    pair = issue_token_pair(user)
    browser.cookies[ACCESS_COOKIE_NAME] = pair.access_token
    browser.cookies[REFRESH_COOKIE_NAME] = pair.refresh_token
    return browser


@pytest.mark.django_db
class TestCheckApiVersionMiddleware:
    @pytest.mark.scenario("UPDATE-R3.1")
    def test_too_old_frontend_saves_nothing_and_stays_logged_in(
        self, browser: Client, user: User, settings: SettingsWrapper
    ) -> None:
        settings.MIN_API_VERSION = 2
        Security.objects.create(id="2330", name="台積電", market=Market.TSE)
        trade_record = {
            "sid": "2330",
            "deal_time": date(2026, 12, 1),
            "deal_price": 100,
            "deal_quantity": 1000,
            "handling_fee": 20,
        }

        rejected = browser.post(
            "/api/trade-records/",
            trade_record,
            content_type="application/json",
            HTTP_ACCEPT=_make_accept("1"),
        )

        _assert_rejected(rejected)
        assert not rejected.cookies
        assert not TradeRecord.objects.exists()
        assert RefreshToken.objects.get(user=user).revoked_at is None

        accepted = browser.post(
            "/api/trade-records/",
            trade_record,
            content_type="application/json",
            HTTP_ACCEPT=_make_accept("2"),
        )

        assert accepted.status_code == 200
        assert TradeRecord.objects.filter(owner=user).count() == 1

    @pytest.mark.scenario("UPDATE-R3.2")
    @pytest.mark.parametrize(
        "accept",
        [
            None,
            "*/*",
            "application/json",
            _make_accept(""),
            _make_accept("1.5"),
            _make_accept("latest"),
            "application/json; version*=nonexistent-charset''1",
        ],
    )
    def test_request_without_integer_version_counts_as_version_0(
        self, browser: Client, settings: SettingsWrapper, accept: str | None
    ) -> None:
        headers = {} if accept is None else {"accept": accept}

        settings.MIN_API_VERSION = 1
        _assert_rejected(browser.get("/api/account/me", headers=headers))

        settings.MIN_API_VERSION = 0
        assert browser.get("/api/account/me", headers=headers).status_code == 200

    @pytest.mark.scenario("UPDATE-R3.3")
    def test_version_equal_to_the_minimum_is_accepted(
        self, browser: Client, user: User, settings: SettingsWrapper
    ) -> None:
        settings.MIN_API_VERSION = 2

        response = browser.get("/api/account/me", HTTP_ACCEPT=_make_accept("2"))

        assert response.status_code == 200
        assert response.json()["email"] == user.email

    def test_rejects_before_checking_the_csrf_token(
        self, settings: SettingsWrapper
    ) -> None:
        """
        The frontend answers a CSRF failure by getting a new token and trying again,
        which cannot help a frontend that is too old.
        """
        settings.MIN_API_VERSION = 2
        browser = Client(enforce_csrf_checks=True)

        response = browser.post(
            "/api/account/logout", HTTP_ACCEPT=_make_accept("1"), HTTP_ORIGIN=ORIGIN
        )

        _assert_rejected(response)

    def test_rejection_can_be_read_across_origins(
        self, settings: SettingsWrapper
    ) -> None:
        """
        Without the CORS headers, the frontend in production sees a network error
        instead of the rejection.
        """
        settings.MIN_API_VERSION = 2

        response = Client().get(
            "/api/account/me", HTTP_ACCEPT=_make_accept("1"), HTTP_ORIGIN=ORIGIN
        )

        _assert_rejected(response)
        assert response["Access-Control-Allow-Origin"] == ORIGIN
        assert response["Access-Control-Allow-Credentials"] == "true"

    @pytest.mark.scenario("UPDATE-R3.5")
    def test_deleted_endpoint_rejects_too_old_frontend(
        self, settings: SettingsWrapper
    ) -> None:
        settings.MIN_API_VERSION = 2

        too_old = Client().get("/api/deleted", HTTP_ACCEPT=_make_accept("1"))
        current = Client().get("/api/deleted", HTTP_ACCEPT=_make_accept("2"))

        _assert_rejected(too_old)
        assert current.status_code == 404

    def test_health_check_needs_no_version(self, settings: SettingsWrapper) -> None:
        settings.MIN_API_VERSION = 1

        assert Client().get("/api/health/").status_code == 200
