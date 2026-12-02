"""Slice 1: invite, first sign-in, sign-in with 2FA, lockout, idle time-out (Design section 8)."""

import time
from datetime import timedelta

import pytest
from django.utils import timezone

from accounts import totp
from accounts.models import Invite, User
from accounts.services import create_invite
from audit.models import AuditEvent

from .conftest import Browser, b64, keys, now_code, secret_from

pytestmark = pytest.mark.django_db


def sign_in(b: Browser, username: str, auth_key: str, secret: bytes, offset: int = 0):
    r1 = b.post("/api/v1/auth/login", {"username": username, "auth_key": auth_key})
    assert r1.status_code == 200, r1.content
    return b.post("/api/v1/auth/code", {"code": now_code(secret, offset)})


# ---------- invites and first sign-in ----------


def test_invite_flow_sets_up_keys_and_2fa_and_signs_in():
    user = User.objects.create_user("meena", "meena@example.com", "Meena")
    raw = create_invite(user)
    b = Browser()
    info = b.post("/api/v1/auth/invite/check", {"token": raw}).json()
    assert info["username"] == "meena" and len(info["kdf"]["salt"]) > 0
    secret = secret_from(b.post("/api/v1/auth/invite/start", {"token": raw}))
    k = keys()
    me = b.post("/api/v1/auth/invite/complete", {"token": raw, **k, "code": now_code(secret)})
    assert me.status_code == 200
    body = me.json()
    assert body["username"] == "meena"
    assert body["keys"]["public_key"] == k["public_key"]
    assert body["keys"]["enc_private_key"] == k["enc_private_key"]
    user.refresh_from_db()
    assert user.status == "active" and user.mfa_enabled_at is not None
    assert user.totp_pending_enc is None and user.totp_secret_enc
    # The server stored a hash of the auth key, never the key itself.
    assert k["auth_key"] not in user.password and user.password.startswith("argon2")
    assert b.get("/api/v1/auth/me").status_code == 200


def test_invite_works_once():
    user = User.objects.create_user("vijay", "vijay@example.com", "Vijay")
    raw = create_invite(user)
    b = Browser()
    secret = secret_from(b.post("/api/v1/auth/invite/start", {"token": raw}))
    assert b.post("/api/v1/auth/invite/complete", {"token": raw, **keys(), "code": now_code(secret)}).status_code == 200
    again = Browser().post("/api/v1/auth/invite/check", {"token": raw})
    assert again.status_code == 400


def test_expired_and_replaced_invites_are_refused():
    user = User.objects.create_user("karthik", "karthik@example.com", "Karthik")
    old = create_invite(user)
    new = create_invite(user)  # the older link stops working
    assert Browser().post("/api/v1/auth/invite/check", {"token": old}).status_code == 400
    Invite.objects.filter(user=user).update(expires_at=timezone.now() - timedelta(minutes=1))
    assert Browser().post("/api/v1/auth/invite/check", {"token": new}).status_code == 400


def test_wrong_2fa_code_at_setup_is_refused():
    user = User.objects.create_user("nisha", "nisha@example.com", "Nisha")
    raw = create_invite(user)
    b = Browser()
    secret = secret_from(b.post("/api/v1/auth/invite/start", {"token": raw}))
    wrong = str((int(now_code(secret)) + 1) % 1_000_000).zfill(6)
    r = b.post("/api/v1/auth/invite/complete", {"token": raw, **keys(), "code": wrong})
    assert r.status_code == 400
    user.refresh_from_db()
    assert user.status == "invited"


def test_bad_key_sizes_are_refused():
    user = User.objects.create_user("deepak", "deepak@example.com", "Deepak")
    raw = create_invite(user)
    b = Browser()
    secret = secret_from(b.post("/api/v1/auth/invite/start", {"token": raw}))
    k = keys() | {"public_key": b64(b"short")}
    assert b.post("/api/v1/auth/invite/complete", {"token": raw, **k, "code": now_code(secret)}).status_code == 400


# ---------- sign-in ----------


def test_sign_in_with_password_then_code(make_active_user):
    user, auth_key, secret = make_active_user("ravi", "custodian")
    b = Browser()
    pre = b.post("/api/v1/auth/prelogin", {"username": "ravi"}).json()
    assert pre["salt"] == b64(bytes(user.kdf_salt))
    assert b.get("/api/v1/auth/me").status_code == 401
    me = sign_in(b, "ravi", auth_key, secret, offset=1)  # a different step from the setup code
    assert me.status_code == 200 and me.json()["role"] == "custodian"
    assert b.get("/api/v1/auth/me").status_code == 200
    assert AuditEvent.objects.filter(action="Signed in", actor=user).exists()


def test_password_step_alone_does_not_sign_in(make_active_user):
    _, auth_key, _ = make_active_user("priya")
    b = Browser()
    assert b.post("/api/v1/auth/login", {"username": "priya", "auth_key": auth_key}).status_code == 200
    assert b.get("/api/v1/auth/me").status_code == 401


def test_unknown_user_gets_same_error_and_a_stable_fake_salt(db):
    b = Browser()
    s1 = b.post("/api/v1/auth/prelogin", {"username": "nobody"}).json()
    s2 = b.post("/api/v1/auth/prelogin", {"username": "NOBODY"}).json()
    assert s1 == s2 and len(s1["salt"]) == 24  # 16 bytes, base64
    r = b.post("/api/v1/auth/login", {"username": "nobody", "auth_key": b64(b"x" * 32)})
    assert r.status_code == 400 and r.json()["error"] == "Wrong username, password or code."


def test_code_cannot_be_reused(make_active_user):
    _, auth_key, secret = make_active_user("lakshmi", "iso")
    b = Browser()
    assert sign_in(b, "lakshmi", auth_key, secret, offset=1).status_code == 200
    b2 = Browser()
    assert sign_in(b2, "lakshmi", auth_key, secret, offset=1).status_code == 400


def test_invited_user_cannot_sign_in_with_password(db):
    User.objects.create_user("sanjay", "sanjay@example.com", "Sanjay")
    r = Browser().post("/api/v1/auth/login", {"username": "sanjay", "auth_key": b64(b"y" * 32)})
    assert r.status_code == 400


def test_five_wrong_passwords_lock_for_15_minutes(make_active_user):
    user, auth_key, secret = make_active_user("mohan", "mgmt")
    b = Browser()
    for _ in range(5):
        assert b.post("/api/v1/auth/login", {"username": "mohan", "auth_key": b64(b"z" * 32)}).status_code == 400
    user.refresh_from_db()
    assert user.locked_until and user.locked_until > timezone.now()
    right = b.post("/api/v1/auth/login", {"username": "mohan", "auth_key": auth_key})
    assert right.status_code == 423 and "locked until" in right.json()["error"]
    assert AuditEvent.objects.filter(action="Account locked", actor=user).exists()


def test_ten_failures_in_a_day_need_an_admin(make_active_user):
    user, _, _ = make_active_user("suresh", "admin")
    b = Browser()
    for _ in range(10):
        b.post("/api/v1/auth/login", {"username": "suresh", "auth_key": b64(b"q" * 32)})
        User.objects.filter(pk=user.pk).update(locked_until=None)  # skip the 15-minute waits
    user.refresh_from_db()
    assert user.admin_locked


def test_wrong_codes_also_lock(make_active_user):
    user, auth_key, secret = make_active_user("meena2")
    b = Browser()
    b.post("/api/v1/auth/login", {"username": "meena2", "auth_key": auth_key})
    for _ in range(5):
        b.post("/api/v1/auth/code", {"code": "000000" if now_code(secret, 1) != "000000" else "111111"})
    user.refresh_from_db()
    assert user.is_locked()


def test_code_step_expires(make_active_user, settings):
    _, auth_key, secret = make_active_user("arun2")
    b = Browser()
    b.post("/api/v1/auth/login", {"username": "arun2", "auth_key": auth_key})
    session = b.c.session
    session["mfa_at"] = time.time() - settings.VAULT_MFA_STEP_SECONDS - 1
    session.save()
    assert b.post("/api/v1/auth/code", {"code": now_code(secret, 1)}).status_code == 400


# ---------- sessions ----------


def test_idle_time_out_signs_out(make_active_user, settings):
    _, auth_key, secret = make_active_user("idle")
    b = Browser()
    assert sign_in(b, "idle", auth_key, secret, offset=1).status_code == 200
    session = b.c.session
    session["last_activity"] = time.time() - settings.VAULT_IDLE_MINUTES * 60 - 5
    session.save()
    r = b.get("/api/v1/auth/me")
    assert r.status_code == 401 and r.json()["reason"] == "idle"
    assert b.get("/api/v1/auth/me").status_code == 401


def test_sign_out(make_active_user):
    _, auth_key, secret = make_active_user("out")
    b = Browser()
    sign_in(b, "out", auth_key, secret, offset=1)
    assert b.post("/api/v1/auth/logout").status_code == 200
    assert b.get("/api/v1/auth/me").status_code == 401


def test_csrf_is_required_even_before_sign_in(db):
    b = Browser()
    r = b.post("/api/v1/auth/prelogin", {"username": "x"}, csrf=False)
    assert r.status_code == 403


def test_totp_window_is_plus_minus_one_step():
    secret = b"0123456789abcdef0123"
    now = 1_700_000_000
    step = now // totp.STEP
    assert totp.match(secret, totp.code_at(secret, step - 1), None, now) == step - 1
    assert totp.match(secret, totp.code_at(secret, step + 2), None, now) is None
    assert totp.match(secret, totp.code_at(secret, step), step, now) is None  # already used
