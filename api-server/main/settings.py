import logging
from pathlib import Path

from main.core.error_notifications import enable_error_notifications
from main.env import Env, env
from main.origins import (
    get_allowed_hosts,
    get_csrf_cookie_domain,
    get_csrf_trusted_origins,
    get_public_frontend_origin,
)

logging.basicConfig(
    level=env.LOG_LEVEL,
    format="%(asctime)s \033[1m[%(levelname)s]\033[0m\t%(name)s::%(filename)s:%(lineno)d\n%(message)s\n",
)
enable_error_notifications(logging.getLogger())

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = env.SECRET_KEY
DEBUG = env.ENV == Env.DEV
JWT_ALGORITHM = "HS256"

# See "不相容的 API 修改" in docs/specs/architecture/deployment.md before raising it.
MIN_API_VERSION = 0

ALLOWED_HOSTS = get_allowed_hosts()
# reverse-proxy/nginx.conf must allow the same origins, headers and methods.
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = [get_public_frontend_origin()]
CSRF_COOKIE_SAMESITE = "Strict"
CSRF_COOKIE_SECURE = True
CSRF_FAILURE_VIEW = "main.account.views.csrf_failure"
CSRF_COOKIE_DOMAIN = get_csrf_cookie_domain()
CSRF_TRUSTED_ORIGINS = get_csrf_trusted_origins()

ROOT_URLCONF = "main.urls"
WSGI_APPLICATION = "main.wsgi.application"
AUTH_USER_MODEL = "account.User"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "corsheaders",
    "main.core",
    "main.account",
    "main.billing",
    "main.market",
    "main.stock_memo",
    "main.trade_plan",
    "main.favorite",
    "main.trade_record",
    "main.cash_dividend",
    "main.handling_fee",
    "main.issue_report",
    "main.usage",
    "main.admin_console",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    # After CorsMiddleware, so that the frontend can read a rejection, and before the
    # middleware that check the CSRF token and the login.
    "main.core.middleware.check_api_version_middleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "csp.middleware.CSPMiddleware",
    "main.account.middleware.check_login_status_middleware",
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env.DB_NAME,
        "USER": env.DB_USER,
        "PASSWORD": env.DB_PASSWORD,
        "HOST": env.DB_HOST,
        "PORT": env.DB_PORT,
    }
}

REDIS_TIMEOUT_SECONDS = 10

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": f"redis://{env.REDIS_HOST}:{env.REDIS_PORT}",
        # Without these, a call to a Redis that does not answer never returns.
        "OPTIONS": {
            "socket_connect_timeout": REDIS_TIMEOUT_SECONDS,
            "socket_timeout": REDIS_TIMEOUT_SECONDS,
        },
    }
}

AUTHENTICATION_BACKENDS = [
    "main.account.backends.MyBackend",
    "django.contrib.auth.backends.ModelBackend",
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Taipei"
USE_TZ = True
USE_I18N = True
USE_L10N = True

if env.SQL_LOG:
    LOGGING = {
        "version": 1,
        "disable_existing_loggers": False,
        "handlers": {"console": {"level": "DEBUG", "class": "logging.StreamHandler"}},
        "loggers": {
            "django.db.backends": {
                "handlers": ["console"],
                "level": "DEBUG",
                "propagate": False,
            }
        },
    }
