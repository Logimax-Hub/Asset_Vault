import base64
import os

import pytest
from django.test import Client

from accounts import totp
from accounts.models import User
from accounts.services import create_invite


class Browser:
    """Plays the browser: keeps cookies, sends the CSRF header, and makes keys like the React app."""

    def __init__(self, ip: str = "127.0.0.1"):
        self.c = Client(enforce_csrf_checks=True, REMOTE_ADDR=ip)
        self.c.get("/api/v1/auth/csrf")

    def _csrf(self) -> str:
        return self.c.cookies["csrftoken"].value

    def post(self, url, data=None, csrf=True):
        headers = {"HTTP_X_CSRFTOKEN": self._csrf()} if csrf else {}
        return self.c.post(url, data or {}, content_type="application/json", **headers)

    def get(self, url):
        return self.c.get(url)


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def keys() -> dict:
    """What the browser sends at first sign-in (random stand-ins for the libsodium output)."""
    return {
        "auth_key": b64(os.urandom(32)),
        "public_key": b64(os.urandom(32)),
        "enc_private_key": b64(os.urandom(48)),
        "nonce": b64(os.urandom(24)),
    }


def secret_from(resp) -> bytes:
    s = resp.json()["secret"]
    return base64.b32decode(s + "=" * (-len(s) % 8))


def now_code(secret: bytes, offset: int = 0) -> str:
    return totp.code_at(secret, totp.current_step() + offset)


@pytest.fixture
def browser():
    return Browser()


@pytest.fixture
def make_active_user(db):
    """Creates a user and runs the full invite flow. Returns (user, auth_key_b64, totp_secret)."""

    def _make(username="arun", role="member"):
        user = User.objects.create_user(username, f"{username}@example.com", username.title(), role=role)
        raw = create_invite(user)
        b = Browser()
        secret = secret_from(b.post("/api/v1/auth/invite/start", {"token": raw}))
        k = keys()
        resp = b.post("/api/v1/auth/invite/complete", {"token": raw, **k, "code": now_code(secret)})
        assert resp.status_code == 200, resp.content
        user.refresh_from_db()
        return user, k["auth_key"], secret

    return _make


@pytest.fixture
def signed_in(make_active_user):
    """Creates a user of `role`, signs them in, and returns the Browser (with .user, .auth_key, .secret)."""

    def _sign_in(username: str, role: str = "member", ip: str = "127.0.0.1") -> Browser:
        user, auth_key, secret = make_active_user(username, role)
        b = Browser(ip)
        r = b.post("/api/v1/auth/login", {"username": username, "auth_key": auth_key})
        assert r.status_code == 200, r.content
        r = b.post("/api/v1/auth/code", {"code": now_code(secret, 1)})
        assert r.status_code == 200, r.content
        b.user, b.auth_key, b.secret = user, auth_key, secret
        return b

    return _sign_in


def fresh_code(user, secret: bytes) -> str:
    """A code the server will accept again in the same test: forgets the last used time step."""
    type(user).objects.filter(pk=user.pk).update(totp_last_step=None)
    return now_code(secret)
