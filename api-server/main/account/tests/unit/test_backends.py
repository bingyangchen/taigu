import base64
import hmac
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import jwt
import pytest
from django.conf import settings
from django.db import OperationalError
from django.http import HttpRequest

from main.account import OAuthOrganization
from main.account.backends import MyBackend
from main.account.models import User
from main.account.services.tokens import issue_token_pair


@pytest.mark.django_db
class TestMyBackend:
    @pytest.fixture
    def backend(self) -> MyBackend:
        return MyBackend()

    @pytest.fixture
    def request_obj(self) -> HttpRequest:
        return HttpRequest()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    def test_authenticate_valid_token_success(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user == user

    def test_authenticate_expired_token(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) - timedelta(days=1)).timestamp()),
        }
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_invalid_token_format(
        self, backend: MyBackend, request_obj: HttpRequest
    ) -> None:
        token = "invalid_token_format"  # noqa: S105

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    @pytest.mark.filterwarnings("ignore::jwt.warnings.InsecureKeyLengthWarning")
    def test_authenticate_wrong_secret_key(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(
            payload, "wrong_secret_key", algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_missing_user_id(
        self, backend: MyBackend, request_obj: HttpRequest
    ) -> None:
        payload = {"exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp())}
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_missing_exp(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        payload = {"id": str(user.id)}
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_nonexistent_user(
        self, backend: MyBackend, request_obj: HttpRequest
    ) -> None:
        payload = {
            "id": "00000000-0000-0000-0000-000000000000",
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_user_deactivated(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        User.objects.filter(id=user.id).update(is_active=False)
        user.refresh_from_db()

        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(
            payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM
        )

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_issued_access_token(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        token_pair = issue_token_pair(user)

        authenticated_user = backend.authenticate(request_obj, token_pair.access_token)

        assert authenticated_user == user

    def test_authenticate_raises_when_the_database_is_down(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        """
        Otherwise the backend would answer 401 to a logged-in user, and nobody would be
        notified that the database is down.
        """
        token = issue_token_pair(user).access_token

        with (
            patch.object(User.objects, "get", side_effect=OperationalError),
            pytest.raises(OperationalError),
        ):
            backend.authenticate(request_obj, token)

    def test_authenticate_token_in_previous_library_format(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        """
        Access tokens issued by python-jose before a deploy must keep working after it,
        so a hand-built token in its exact format has to authenticate.
        """
        header = _encode_segment(b'{"alg":"HS256","typ":"JWT"}')
        exp = int((datetime.now(UTC) + timedelta(minutes=15)).timestamp())
        payload = _encode_segment(f'{{"id":"{user.id}","exp":{exp}}}'.encode())
        signature = hmac.new(
            settings.SECRET_KEY.encode(), f"{header}.{payload}".encode(), "sha256"
        ).digest()
        token = f"{header}.{payload}.{_encode_segment(signature)}"

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user == user

    @pytest.mark.filterwarnings("ignore::jwt.warnings.InsecureKeyLengthWarning")
    @pytest.mark.parametrize("algorithm", ["HS384", "HS512"])
    def test_authenticate_other_algorithm(
        self, backend: MyBackend, request_obj: HttpRequest, user: User, algorithm: str
    ) -> None:
        """
        The server, not the token, picks the algorithm; otherwise whoever crafts a
        token could pick the one the signature is checked with.
        """
        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(payload, settings.SECRET_KEY, algorithm=algorithm)

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None

    def test_authenticate_unsigned_token(
        self, backend: MyBackend, request_obj: HttpRequest, user: User
    ) -> None:
        payload = {
            "id": str(user.id),
            "exp": int((datetime.now(UTC) + timedelta(days=30)).timestamp()),
        }
        token = jwt.encode(payload, None, algorithm="none")

        authenticated_user = backend.authenticate(request_obj, token)

        assert authenticated_user is None


def _encode_segment(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
