class OAuthOrganization:
    GOOGLE = "google"
    FACEGOOK = "facebook"
    CHOICES = ((GOOGLE, GOOGLE), (FACEGOOK, FACEGOOK))


ACCESS_COOKIE_NAME = "__Host-access_token"
REFRESH_COOKIE_NAME = "__Secure-refresh_token"
OAUTH_COOKIE_NAME = "__Secure-oauth_state"
