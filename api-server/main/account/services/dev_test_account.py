from main.account import OAuthOrganization
from main.account.models import User
from main.billing.services.entitlements import ensure_billing_profile

_OAUTH_ID = "dev-test-account"
_EMAIL = "test@local.taigu.tw"
_USERNAME = "測試帳號"


def get_or_create_dev_test_account() -> User:
    user, _ = User.objects.get_or_create(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id=_OAUTH_ID,
        defaults={"email": _EMAIL, "username": _USERNAME},
    )
    ensure_billing_profile(user)
    return user


def get_dev_test_account() -> User | None:
    return User.objects.filter(
        oauth_org=OAuthOrganization.GOOGLE, oauth_id=_OAUTH_ID
    ).first()
