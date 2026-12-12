import pytest

from main.account import OAuthOrganization
from main.account.models import User


@pytest.fixture
def user() -> User:
    return User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="oauth-id",
        email="test@example.com",
        username="Test User",
    )
