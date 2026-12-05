import pytest
from django.urls import Resolver404, resolve

from main.account import views


class TestAccountUrls:
    def test_all_url_patterns_resolve_correctly(self) -> None:
        url_patterns = [
            ("/api/account/csrf-token/", views.csrf_token),
            ("/api/account/csrf-token", views.csrf_token),
            ("/api/account/authorization-url/", views.get_authorization_url),
            ("/api/account/authorization-url", views.get_authorization_url),
            ("/api/account/google-login/", views.google_login),
            ("/api/account/google-login", views.google_login),
            ("/api/account/refresh-token/", views.refresh_token),
            ("/api/account/refresh-token", views.refresh_token),
            ("/api/account/logout/", views.logout),
            ("/api/account/logout", views.logout),
            ("/api/account/me/", views.me),
            ("/api/account/me", views.me),
            ("/api/account/open-session/", views.open_session),
            ("/api/account/open-session", views.open_session),
            ("/api/account/update/", views.update),
            ("/api/account/update", views.update),
            ("/api/account/change-binding/", views.change_google_binding),
            ("/api/account/change-binding", views.change_google_binding),
            ("/api/account/dev-login/", views.dev_login),
            ("/api/account/dev-login", views.dev_login),
        ]

        for url, expected_view in url_patterns:
            resolver = resolve(url)
            assert resolver.func == expected_view

    def test_url_patterns_configuration(self) -> None:
        from main.account.urls import urlpatterns

        assert len(urlpatterns) == 10

        patterns = []
        for pattern in urlpatterns:
            if hasattr(pattern, "pattern") and hasattr(pattern.pattern, "_regex"):
                patterns.append(pattern.pattern._regex)

        assert len(patterns) == len(set(patterns))

    def test_url_patterns_regex_format(self) -> None:
        from main.account.urls import urlpatterns

        expected_patterns = [
            r"^csrf-token[/]?$",
            r"^authorization-url[/]?$",
            r"^google-login[/]?$",
            r"^refresh-token[/]?$",
            r"^logout[/]?$",
            r"^me[/]?$",
            r"^open-session[/]?$",
            r"^update[/]?$",
            r"^change-binding[/]?$",
            r"^dev-login[/]?$",
        ]

        actual_patterns = []
        for pattern in urlpatterns:
            if hasattr(pattern, "pattern") and hasattr(pattern.pattern, "_regex"):
                actual_patterns.append(pattern.pattern._regex)

        expected_patterns.sort()
        actual_patterns.sort()

        assert actual_patterns == expected_patterns

    def test_url_patterns_case_sensitivity(self) -> None:
        url = "/api/account/google-login/"

        with pytest.raises(Resolver404):
            resolve(url.upper())
