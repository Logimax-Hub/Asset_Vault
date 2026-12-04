"""Every API answer, signed in or not and error or not, carries the no-cache and lock-down headers."""

import pytest

from common.headers import API_HEADERS

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("path", ["/api/v1/auth/csrf", "/api/v1/auth/me", "/api/v1/people/", "/api/v1/no-such-route"])
def test_api_answers_carry_security_headers(client, path):
    r = client.get(path)
    for name, value in API_HEADERS.items():
        assert r[name] == value, f"{path}: {name}"
    assert "no-store" in r["Cache-Control"]
