import pytest
from django.http import HttpRequest, HttpResponse

from main.account import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME
from main.account.cookies import (
    REFRESH_COOKIE_PATH,
    delete_auth_cookies,
    get_access_token,
    get_refresh_token,
    set_auth_cookies,
)
from main.env import Env, env


class TestSetAuthCookies:
    def test_cookies_are_host_only_strict_secure_and_httponly(self) -> None:
        response = set_auth_cookies(HttpResponse(), "access", "refresh")

        access = response.cookies[ACCESS_COOKIE_NAME]
        assert access.value == "access"
        assert access["secure"]
        assert access["httponly"]
        assert access["samesite"] == "Strict"
        assert access["domain"] == ""
        assert access["path"] == "/"

        refresh = response.cookies[REFRESH_COOKIE_NAME]
        assert refresh.value == "refresh"
        assert refresh["secure"]
        assert refresh["httponly"]
        assert refresh["samesite"] == "Strict"
        assert refresh["domain"] == ""
        assert refresh["path"] == REFRESH_COOKIE_PATH

    def test_cookies_stay_host_only_in_prod(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Prod shares the CSRF cookie with the frontend's domain; the JWT cookies
        must still belong to the backend's host alone.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)

        response = set_auth_cookies(HttpResponse(), "access", "refresh")

        assert response.cookies[ACCESS_COOKIE_NAME]["domain"] == ""
        assert response.cookies[REFRESH_COOKIE_NAME]["domain"] == ""


class TestDeleteAuthCookies:
    def test_expires_both_cookies(self) -> None:
        response = delete_auth_cookies(HttpResponse())

        for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME):
            assert response.cookies[name].value == ""
            assert response.cookies[name]["max-age"] == 0
        assert response.cookies[REFRESH_COOKIE_NAME]["path"] == REFRESH_COOKIE_PATH

    def test_deletion_stays_host_only_in_prod(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A deletion only reaches a cookie set for the same domain, so it must match
        the host-only cookies that set_auth_cookies issues.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)

        response = delete_auth_cookies(HttpResponse())

        assert response.cookies[ACCESS_COOKIE_NAME]["domain"] == ""
        assert response.cookies[REFRESH_COOKIE_NAME]["domain"] == ""


class TestTokenGetters:
    def test_reads_the_auth_cookies(self) -> None:
        request = HttpRequest()
        request.COOKIES = {ACCESS_COOKIE_NAME: "access", REFRESH_COOKIE_NAME: "refresh"}

        assert get_access_token(request) == "access"
        assert get_refresh_token(request) == "refresh"

    def test_defaults_to_empty_string(self) -> None:
        request = HttpRequest()
        request.COOKIES = {}

        assert get_access_token(request) == ""
        assert get_refresh_token(request) == ""
