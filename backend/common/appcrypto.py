"""Server-side encryption for values the server must use itself, such as 2FA secrets.

Login passwords for assets are NOT handled here: those are encrypted in the browser and the
server only ever stores their encrypted text (Design section 10).
"""

import base64
import hashlib
import hmac
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings

_NONCE = 12


def _key() -> bytes:
    key = base64.b64decode(settings.VAULT_APP_KEY)
    if len(key) != 32:
        raise RuntimeError("VAULT_APP_KEY must be 32 bytes, base64-encoded.")
    return key


def seal(plaintext: bytes, context: str) -> bytes:
    """AES-256-GCM. `context` is bound in, so a value can't be moved to another record."""
    nonce = os.urandom(_NONCE)
    return nonce + AESGCM(_key()).encrypt(nonce, plaintext, context.encode())


def open_sealed(blob: bytes, context: str) -> bytes:
    return AESGCM(_key()).decrypt(bytes(blob[:_NONCE]), bytes(blob[_NONCE:]), context.encode())


def derived_key(label: str) -> bytes:
    """A separate key for each purpose, derived from SECRET_KEY."""
    return hmac.new(settings.SECRET_KEY.encode(), label.encode(), hashlib.sha256).digest()
