import pytest

from main.env import Env, env
from main.origins import get_allowed_hosts, get_csrf_trusted_origins

_TUNNEL_HOST = "tunnel.taigu.tw"


class TestDevTunnelOrigins:
    def test_dev_accepts_only_the_tunnel_host_of_make_tunnel(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Other devices open the dev environment through this hostname, and no other
        site under taigu.tw may pass the dev backend's host and CSRF origin checks.
        """
        monkeypatch.setattr(env, "ENV", Env.DEV)
        monkeypatch.setattr(env, "TUNNEL_HOST", _TUNNEL_HOST)

        assert get_allowed_hosts() == ["local.taigu.tw", "127.0.0.1", _TUNNEL_HOST]
        assert get_csrf_trusted_origins() == [
            "https://local.taigu.tw",
            f"https://{_TUNNEL_HOST}",
        ]

    def test_dev_without_tunnel_host_accepts_only_its_own_hosts(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Most developers never set TUNNEL_HOST, and Django fails every request when
        ALLOWED_HOSTS holds None.
        """
        monkeypatch.setattr(env, "ENV", Env.DEV)
        monkeypatch.setattr(env, "TUNNEL_HOST", None)

        assert get_allowed_hosts() == ["local.taigu.tw", "127.0.0.1"]
        assert get_csrf_trusted_origins() == ["https://local.taigu.tw"]

    def test_prod_does_not_accept_the_tunnel_host(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A page on the tunnel hostname must not pass the prod backend's host and CSRF
        origin checks, even if TUNNEL_HOST is set by mistake.
        """
        monkeypatch.setattr(env, "ENV", Env.PROD)
        monkeypatch.setattr(env, "TUNNEL_HOST", _TUNNEL_HOST)

        assert get_allowed_hosts() == ["api.taigu.tw", "127.0.0.1"]
        assert get_csrf_trusted_origins() == ["https://taigu.tw"]
