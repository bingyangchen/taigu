import pytest

from main.env import Env, env
from main.origins import get_allowed_hosts, get_csrf_trusted_origins

NGROK_URL = "example.ngrok-free.dev"


class TestDevTunnelOrigins:
    def test_dev_accepts_only_the_ngrok_url_of_make_tunnel(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Other devices open the dev environment through this URL, and no one else's
        ngrok URL may pass the dev backend's host and CSRF origin checks.
        """
        monkeypatch.setattr(env, "ENV", Env.DEV)
        monkeypatch.setattr(env, "NGROK_URL", NGROK_URL)

        assert get_allowed_hosts() == ["local.taigu.tw", "127.0.0.1", NGROK_URL]
        assert get_csrf_trusted_origins() == [
            "https://local.taigu.tw",
            f"https://{NGROK_URL}",
        ]

    def test_dev_without_ngrok_url_accepts_only_its_own_hosts(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Most developers never set NGROK_URL, and Django fails every request when
        ALLOWED_HOSTS holds None.
        """
        monkeypatch.setattr(env, "ENV", Env.DEV)
        monkeypatch.setattr(env, "NGROK_URL", None)

        assert get_allowed_hosts() == ["local.taigu.tw", "127.0.0.1"]
        assert get_csrf_trusted_origins() == ["https://local.taigu.tw"]

    def test_prod_does_not_accept_ngrok_urls(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A page on an ngrok URL must not pass the prod backend's host and CSRF origin
        checks, even if NGROK_URL is set by mistake.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)
        monkeypatch.setattr(env, "NGROK_URL", NGROK_URL)

        assert get_allowed_hosts() == ["api.taigu.tw", "127.0.0.1"]
        assert get_csrf_trusted_origins() == ["https://taigu.tw"]
