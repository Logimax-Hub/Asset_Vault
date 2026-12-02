"""Authenticator-app codes (RFC 6238), using django-otp's HOTP function (Design D1)."""

import base64
import hmac
import os
import time
from urllib.parse import quote

from django_otp.oath import hotp

STEP = 30
DIGITS = 6
ISSUER = "Asset Vault"


def new_secret() -> bytes:
    return os.urandom(20)


def current_step(now: float | None = None) -> int:
    return int((time.time() if now is None else now) // STEP)


def code_at(secret: bytes, step: int) -> str:
    return str(hotp(secret, step, digits=DIGITS)).zfill(DIGITS)


def otpauth_uri(secret: bytes, username: str) -> str:
    b32 = base64.b32encode(secret).decode().rstrip("=")
    label = quote(f"{ISSUER}:{username}")
    return f"otpauth://totp/{label}?secret={b32}&issuer={quote(ISSUER)}&algorithm=SHA1&digits={DIGITS}&period={STEP}"


def b32(secret: bytes) -> str:
    return base64.b32encode(secret).decode().rstrip("=")


def match(secret: bytes, code: str, last_step: int | None, now: float | None = None) -> int | None:
    """Returns the matching time step, or None. Accepts ±1 step (±30 s); a step can be used once."""
    code = (code or "").strip()
    if len(code) != DIGITS or not code.isdigit():
        return None
    here = current_step(now)
    for step in (here - 1, here, here + 1):
        if last_step is not None and step <= last_step:
            continue
        if hmac.compare_digest(code_at(secret, step), code):
            return step
    return None
