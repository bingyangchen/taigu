class OAuthOrganization:
    GOOGLE = "google"
    FACEBOOK = "facebook"
    CHOICES = ((GOOGLE, GOOGLE), (FACEBOOK, FACEBOOK))


ACCESS_COOKIE_NAME = "__Host-access_token"
REFRESH_COOKIE_NAME = "__Secure-refresh_token"
OAUTH_COOKIE_NAME = "__Secure-oauth_state"
