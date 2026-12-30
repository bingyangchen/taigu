import jwt
from django.conf import settings
from django.contrib.auth.backends import BaseBackend
from django.http import HttpRequest

from main.account.models import User


class MyBackend(BaseBackend):
    def authenticate(self, request: HttpRequest, token: str) -> User | None:
        user = _get_user(token)
        request.user = user  # type: ignore
        return user


def _get_user(token: str) -> User | None:
    try:
        claims = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": ["id", "exp"]},
        )
        # TODO: read from cache
        return User.objects.get(pk=claims["id"], is_active=True)
    # Not every exception. Otherwise a logged-in user would look logged out while the
    # database is down, and no ERROR would be logged.
    except (jwt.InvalidTokenError, User.DoesNotExist):
        return None
