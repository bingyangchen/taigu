import importlib.util
import inspect
import json
import uuid
from collections.abc import Callable, Iterator
from unittest.mock import Mock, patch

import pytest
from django.apps import apps
from django.http import HttpRequest, JsonResponse
from django.test import RequestFactory
from django.urls import URLPattern, URLResolver, get_resolver

from main.account import OAuthOrganization
from main.account.models import User
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit, redis


@pytest.mark.django_db
class TestRateLimitDecorator:
    @pytest.fixture
    def authenticated_user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def authenticated_request(self, authenticated_user: User) -> HttpRequest:
        request = HttpRequest()
        request.user = authenticated_user  # type: ignore[attr-defined]
        request.method = "GET"  # type: ignore[assignment]
        return request

    @pytest.fixture
    def unauthenticated_request(self) -> HttpRequest:
        request = HttpRequest()
        request.user = Mock()  # type: ignore[attr-defined]
        request.user.is_authenticated = False  # type: ignore[attr-defined]
        request.method = "POST"  # type: ignore[assignment]
        return request

    @pytest.fixture
    def anonymous_user_request(self) -> HttpRequest:
        request = HttpRequest()  # No user attribute
        request.method = "GET"  # type: ignore[assignment]
        return request

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_allows_request_when_under_limit(
        self, mock_lua_script: Mock, authenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=10.0, capacity=20)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        response = test_view(authenticated_request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        response_data = json.loads(response.content.decode("utf-8"))
        assert response_data["message"] == "success"
        mock_lua_script.assert_called_once()
        call_args = mock_lua_script.call_args
        assert call_args.kwargs["args"] == [10.0, 20]

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_blocks_request_when_exceeded(
        self, mock_lua_script: Mock, authenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 0

        @rate_limit(rate=10.0, capacity=20)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        response = test_view(authenticated_request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 429
        response_data = json.loads(response.content.decode("utf-8"))
        assert response_data["message"] == "操作太頻繁，請稍後再試。"
        mock_lua_script.assert_called_once()

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_with_anonymous_user(
        self, mock_lua_script: Mock, anonymous_user_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=5.0, capacity=10)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        response = test_view(anonymous_user_request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        call_args = mock_lua_script.call_args
        [key] = call_args.kwargs["keys"]
        assert key.endswith(":anonymous")
        assert call_args.kwargs["args"] == [5.0, 10]

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_with_unauthenticated_user(
        self, mock_lua_script: Mock, unauthenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=5.0)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        response = test_view(unauthenticated_request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        call_args = mock_lua_script.call_args
        [key] = call_args.kwargs["keys"]
        assert key.endswith(":anonymous")
        assert call_args.kwargs["args"] == [5.0, 5]

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_default_capacity(
        self, mock_lua_script: Mock, authenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=10.5)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        test_view(authenticated_request)

        call_args = mock_lua_script.call_args
        assert call_args.kwargs["args"] == [10.5, 11]  # ceil(10.5)

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_with_custom_capacity(
        self, mock_lua_script: Mock, authenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=10.0, capacity=50)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        test_view(authenticated_request)

        call_args = mock_lua_script.call_args
        assert call_args.kwargs["args"] == [10.0, 50]

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_preserves_view_functionality(
        self, mock_lua_script: Mock, authenticated_request: HttpRequest
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=10.0)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"data": {"user_id": request.user.id}})  # type: ignore[attr-defined]

        response = test_view(authenticated_request)

        assert response.status_code == 200
        response_data = json.loads(response.content.decode("utf-8"))
        assert str(response_data["data"]["user_id"]) == str(
            authenticated_request.user.id
        )  # type: ignore[attr-defined]

    @patch("main.core.decorators.rate_limit.LUA_SCRIPT")
    def test_rate_limit_with_different_users(
        self, mock_lua_script: Mock, authenticated_user: User
    ) -> None:
        mock_lua_script.return_value = 1

        @rate_limit(rate=10.0)
        def test_view(request: HttpRequest) -> JsonResponse:
            return JsonResponse({"message": "success"})

        user2 = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id_2",
            email="test2@example.com",
            username="testuser2",
        )

        request1 = HttpRequest()
        request1.user = authenticated_user  # type: ignore[attr-defined]
        request1.method = "GET"  # type: ignore[assignment]

        request2 = HttpRequest()
        request2.user = user2  # type: ignore[attr-defined]
        request2.method = "GET"  # type: ignore[assignment]

        test_view(request1)
        test_view(request2)

        assert mock_lua_script.call_count == 2
        call1_key = mock_lua_script.call_args_list[0].kwargs["keys"][0]
        call2_key = mock_lua_script.call_args_list[1].kwargs["keys"][0]
        assert call1_key != call2_key
        assert f":{authenticated_user.id}" in call1_key
        assert f":{user2.id}" in call2_key


def _make_view(
    *, rate: float, capacity: int, module: str = __name__
) -> Callable[[HttpRequest], JsonResponse]:
    def view(request: HttpRequest) -> JsonResponse:
        return JsonResponse({})

    view.__module__ = module
    return rate_limit(rate=rate, capacity=capacity)(view)


def _make_request(user: User, path: str, method: str = "POST") -> HttpRequest:
    request = RequestFactory().generic(method, path)
    request.user = user
    return request


def _send(view: Callable, user: User, *, times: int) -> list[int]:
    return [view(_make_request(user, "/api/records")).status_code for _ in range(times)]


def _get_key(user: User) -> str:
    [key] = redis.scan_iter(match=f"rate_limit:*:{user.id}", count=1000)
    return key


def _let_time_pass(user: User, *, seconds: int) -> None:
    redis.hincrby(_get_key(user), "timestamp_ms", -seconds * 1000)


class TestQuotaInRedis:
    @pytest.fixture
    def user(self) -> User:
        return User(id=uuid.uuid4())

    def test_ids_in_the_url_share_one_quota(self, user: User) -> None:
        """Otherwise a user gets around the limit by changing the ID."""
        view = _make_view(rate=1, capacity=2)

        status_codes = [
            view(_make_request(user, f"/api/records/{record_id}")).status_code
            for record_id in range(3)
        ]

        assert status_codes == [200, 200, 429]

    def test_users_methods_and_endpoints_have_separate_quotas(self, user: User) -> None:
        """
        Views in different apps share names, such as `update_or_delete` for trade
        records and for cash dividends.
        """
        path = "/api/records/1"
        view = _make_view(rate=1, capacity=1, module="main.trade_record.views")
        same_name_view = _make_view(
            rate=1, capacity=1, module="main.cash_dividend.views"
        )
        assert view(_make_request(user, path)).status_code == 200
        assert view(_make_request(user, path)).status_code == 429

        assert view(_make_request(User(id=uuid.uuid4()), path)).status_code == 200
        assert view(_make_request(user, path, "DELETE")).status_code == 200
        assert same_name_view(_make_request(user, path)).status_code == 200

    def test_limits_on_one_endpoint_have_separate_quotas(self, user: User) -> None:
        """
        Limits that share a quota count one request twice. The stricter limit also
        must not use up the other one with the requests it rejects.
        """
        view = rate_limit(rate=1, capacity=2)(_make_view(rate=0.1, capacity=3))

        assert _send(view, user, times=4) == [200, 200, 429, 429]
        for key in redis.scan_iter(match=f"rate_limit:*:{user.id}", count=1000):
            redis.hincrby(key, "timestamp_ms", -2000)
        assert _send(view, user, times=2) == [200, 429]

    def test_quota_refills_at_the_rate(self, user: User) -> None:
        view = _make_view(rate=2, capacity=5)
        assert _send(view, user, times=6) == [200] * 5 + [429]

        _let_time_pass(user, seconds=1)

        assert _send(view, user, times=3) == [200, 200, 429]

    def test_quota_never_exceeds_the_capacity(self, user: User) -> None:
        view = _make_view(rate=1, capacity=5)
        assert _send(view, user, times=1) == [200]

        _let_time_pass(user, seconds=4)

        assert _send(view, user, times=6) == [200] * 5 + [429]

    def test_key_expires_once_the_quota_would_be_full(self, user: User) -> None:
        """Redis in production has no memory limit, so no key may stay forever."""
        view = _make_view(rate=0.5, capacity=2)
        for expected_status_code in (200, 200, 429):
            assert _send(view, user, times=1) == [expected_status_code]
            assert 3000 < redis.pttl(_get_key(user)) <= 4000


def _get_view_functions() -> Iterator[Callable]:
    for app_config in apps.get_app_configs():
        if not app_config.name.startswith("main.") or not importlib.util.find_spec(
            f"{app_config.name}.views"
        ):
            continue
        module = importlib.import_module(f"{app_config.name}.views")
        for _, function in inspect.getmembers(module, inspect.isfunction):
            if function.__module__ == module.__name__:
                yield function


def _get_layers(view: Callable) -> Iterator[Callable]:
    layer: Callable | None = view
    while layer is not None:
        yield layer
        layer = getattr(layer, "__wrapped__", None)


def _get_url_patterns(resolver: URLResolver) -> Iterator[URLPattern]:
    for pattern in resolver.url_patterns:
        if isinstance(pattern, URLResolver):
            yield from _get_url_patterns(pattern)
        else:
            yield pattern


def test_rate_limit_never_runs_before_login_check() -> None:
    """
    A request whose access token has expired must get 401, so the frontend
    refreshes the token and retries, instead of a 429 from the quota that all
    anonymous requests share.
    """
    require_login_code = require_login(lambda request: None).__code__
    rate_limit_code = rate_limit(rate=1)(lambda request: None).__code__

    for function in _get_view_functions():
        layer_codes = [layer.__code__ for layer in _get_layers(function)]
        if require_login_code in layer_codes and rate_limit_code in layer_codes:
            assert layer_codes.index(require_login_code) < layer_codes.index(
                rate_limit_code
            ), f"{function.__module__}.{function.__qualname__}"


def test_endpoints_with_an_id_in_the_path_allow_a_burst() -> None:
    """
    All IDs share one quota, so with a capacity of 1, a user who changes two records
    within a second would get a 429.
    """
    rate_limit_code = rate_limit(rate=1)(lambda request: None).__code__
    capacities = {
        f"{pattern.callback.__module__}.{pattern.callback.__qualname__}": (
            inspect.getclosurevars(layer).nonlocals["capacity"]
        )
        for pattern in _get_url_patterns(get_resolver())
        if pattern.pattern.regex.groupindex
        for layer in _get_layers(pattern.callback)
        if layer.__code__ is rate_limit_code
    }

    assert capacities
    assert {view for view, capacity in capacities.items() if capacity <= 1} == set()
