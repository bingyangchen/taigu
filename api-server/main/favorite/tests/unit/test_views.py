import json

import pytest
from django.core.exceptions import ObjectDoesNotExist
from django.http import HttpRequest
from django.test import RequestFactory

from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.favorite.models import Favorite
from main.favorite.views import (
    _create_favorite,
    _delete_favorite,
    create_or_delete_favorite,
    list_favorites,
)
from main.market.models import Security


@pytest.mark.django_db
class TestFavoriteViews:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create(
            oauth_org="google",
            oauth_id="test_user",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market="tse", business="Semiconductor"
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = RequestFactory().post("/")
        request.user = user  # type: ignore
        return request

    @pytest.mark.scenario("FAV-R1.1")
    def test_create_or_delete_favorite_post_method(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        response = create_or_delete_favorite(request_obj, security.pk)

        assert response.status_code == 200
        assert Favorite.objects.filter(
            owner=request_obj.user, security=security
        ).exists()

    @pytest.mark.scenario("FAV-R1.2")
    def test_create_or_delete_favorite_delete_method(
        self, user: User, security: Security
    ) -> None:
        Favorite.objects.create(owner=user, security=security)
        request = RequestFactory().delete("/")
        request.user = user  # type: ignore

        response = create_or_delete_favorite(request, security.pk)

        assert response.status_code == 200
        assert not Favorite.objects.filter(owner=user, security=security).exists()

    @pytest.mark.scenario("FAV-R3.1")
    def test_create_favorite_is_idempotent(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        Favorite.objects.create(owner=request_obj.user, security=security)

        response = _create_favorite(request_obj, security.pk)

        assert response.status_code == 200
        assert (
            Favorite.objects.filter(owner=request_obj.user, security=security).count()
            == 1
        )

    @pytest.mark.scenario("FAV-R2.1")
    def test_free_user_cannot_add_a_favorite_past_the_quota(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        BillingProfile.objects.create(
            user=request_obj.user,
            plan=Plan.FREE,
            subscription_status=SubscriptionStatus.CANCELED,
        )
        for index in range(10):
            other_security = Security.objects.create(
                id=f"9{index:03d}", name=f"Other {index}"
            )
            Favorite.objects.create(owner=request_obj.user, security=other_security)

        response = create_or_delete_favorite(request_obj, security.pk)

        assert response.status_code == 402
        assert json.loads(response.content)["code"] == "QUOTA_EXCEEDED"
        assert not Favorite.objects.filter(
            owner=request_obj.user, security=security
        ).exists()
        assert Favorite.objects.filter(owner=request_obj.user).count() == 10

    @pytest.fixture
    def free_user_at_quota_with_a_delisted_favorite(self, user: User) -> User:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        delisted = Security.objects.create(id="2888", name="新光金", is_delisted=True)
        Favorite.objects.create(owner=user, security=delisted)
        for index in range(9):
            other_security = Security.objects.create(
                id=f"9{index:03d}", name=f"Other {index}"
            )
            Favorite.objects.create(owner=user, security=other_security)
        return user

    @pytest.mark.scenario("FAV-R15.3")
    def test_delisted_favorite_counts_toward_the_quota(
        self, free_user_at_quota_with_a_delisted_favorite: User, security: Security
    ) -> None:
        user = free_user_at_quota_with_a_delisted_favorite
        request = RequestFactory().post("/")
        request.user = user  # type: ignore

        response = create_or_delete_favorite(request, security.pk)

        assert response.status_code == 402
        assert json.loads(response.content)["code"] == "QUOTA_EXCEEDED"
        assert not Favorite.objects.filter(owner=user, security=security).exists()

    @pytest.mark.scenario("FAV-R15.2")
    def test_removing_a_delisted_favorite_frees_a_slot(
        self, free_user_at_quota_with_a_delisted_favorite: User, security: Security
    ) -> None:
        user = free_user_at_quota_with_a_delisted_favorite
        delete_request = RequestFactory().delete("/")
        delete_request.user = user  # type: ignore
        post_request = RequestFactory().post("/")
        post_request.user = user  # type: ignore

        delete_response = create_or_delete_favorite(delete_request, "2888")
        post_response = create_or_delete_favorite(post_request, security.pk)

        assert (delete_response.status_code, post_response.status_code) == (200, 200)
        assert not Favorite.objects.filter(owner=user, security_id="2888").exists()
        assert Favorite.objects.filter(owner=user, security=security).exists()

    def test_create_favorite_unknown_security(self, request_obj: HttpRequest) -> None:
        with pytest.raises(ObjectDoesNotExist):
            _create_favorite(request_obj, "unknown_sid")

    @pytest.mark.scenario("FAV-R1.2")
    def test_delete_favorite_success(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        Favorite.objects.create(owner=request_obj.user, security=security)

        response = _delete_favorite(request_obj, security.pk)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["sid"] == security.pk
        assert not Favorite.objects.filter(
            owner=request_obj.user, security=security
        ).exists()

    def test_delete_favorite_not_found(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        with pytest.raises(ObjectDoesNotExist):
            _delete_favorite(request_obj, security.pk)

    def test_list_favorites_success(self, user: User, security: Security) -> None:
        Favorite.objects.create(owner=user, security=security)
        request = RequestFactory().get("/")
        request.user = user  # type: ignore

        response = list_favorites(request)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["data"] == [security.pk]
