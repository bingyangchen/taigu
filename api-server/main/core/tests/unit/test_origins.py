import pytest

from main.env import Env, env
from main.origins import get_allowed_hosts, get_csrf_trusted_origins


class TestDevTunnelOrigins:
    @pytest.mark.parametrize("domain", ["ngrok-free.app", "ngrok-free.dev"])
    def test_dev_accepts_the_ngrok_url_of_make_tunnel(
        self, monkeypatch: pytest.MonkeyPatch, domain: str
    ) -> None:
        """Other devices open the dev environment through this URL."""
        monkeypatch.setattr(env, "ENV", Env.DEV)

        assert f".{domain}" in get_allowed_hosts()
        assert f"https://*.{domain}" in get_csrf_trusted_origins()

    def test_prod_does_not_accept_ngrok_urls(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A page on anyone's ngrok URL must not pass the prod backend's host and CSRF
        origin checks.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)

        assert get_allowed_hosts() == ["api.taigu.tw", "127.0.0.1"]
        assert get_csrf_trusted_origins() == ["https://taigu.tw"]
