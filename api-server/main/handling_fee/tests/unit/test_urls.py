import pytest
from django.urls import Resolver404, resolve

from main.handling_fee import views


class TestHandlingFeeUrls:
    def test_all_url_patterns_resolve_correctly(self) -> None:
        url_patterns = [
            ("/api/handling-fee/discount/", views.create_or_list_discount),
            ("/api/handling-fee/discount", views.create_or_list_discount),
            ("/api/handling-fee/discount/123/", views.update_or_delete_discount),
            ("/api/handling-fee/discount/123", views.update_or_delete_discount),
        ]

        for url, expected_view in url_patterns:
            resolver = resolve(url)
            assert resolver.func == expected_view

    def test_url_patterns_configuration(self) -> None:
        from main.handling_fee.urls import urlpatterns

        assert len(urlpatterns) == 2

        patterns = []
        for pattern in urlpatterns:
            if hasattr(pattern, "pattern") and hasattr(pattern.pattern, "_regex"):
                patterns.append(pattern.pattern._regex)

        assert len(patterns) == len(set(patterns))

    def test_url_patterns_regex_format(self) -> None:
        from main.handling_fee.urls import urlpatterns

        expected_patterns = [r"^discount[/]?$", r"^discount/(?P<id>\w+)[/]?$"]

        actual_patterns = []
        for pattern in urlpatterns:
            if hasattr(pattern, "pattern") and hasattr(pattern.pattern, "_regex"):
                actual_patterns.append(pattern.pattern._regex)

        expected_patterns.sort()
        actual_patterns.sort()

        assert actual_patterns == expected_patterns

    def test_url_patterns_case_sensitivity(self) -> None:
        url = "/api/handling-fee/discount/"

        with pytest.raises(Resolver404):
            resolve(url.upper())

    def test_invalid_urls_raise_resolver404(self) -> None:
        with pytest.raises(Resolver404):
            resolve("/api/handling-fee/non-existent-url/")

        with pytest.raises(Resolver404):
            resolve("/api/handling-fee/discount//")

    def test_regex_patterns_specificity(self) -> None:
        discount_list = resolve("/api/handling-fee/discount/")
        discount_update = resolve("/api/handling-fee/discount/123/")

        assert discount_list.func == views.create_or_list_discount
        assert discount_update.func == views.update_or_delete_discount
