from .settings import *  # noqa: F403

ALLOWED_HOSTS = [
    "REDACTED",
    "trade-smartly.com",
]
CORS_ALLOWED_ORIGIN_REGEXES = [
    r"^https?://(localhost|127\.0\.0\.1):300[0-9]$",
    r"^https://trade-smartly\.com$",
]
DEBUG = False
