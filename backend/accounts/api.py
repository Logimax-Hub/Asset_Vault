"""Sign-in API. The browser sends keys it derived itself; the Vault password never arrives here."""

import base64
import binascii
import time

from django.conf import settings
from django.contrib.auth import login, logout, update_session_auth_hash
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from audit.log import record
from common.errors import VaultError
from common.views import VaultAPIView
from policy import actions_of
from policy import roles as roles_lib
from policy.catalog import SUPER
from vaultsettings import store
from vaultsettings.services import note_emergency_use

from . import people, services
from .models import User

BACKEND = "django.contrib.auth.backends.ModelBackend"


def b64(raw) -> str:
    return base64.b64encode(bytes(raw)).decode() if raw is not None else None


def unb64(data: dict, field: str, size: int | None = None) -> bytes:
    try:
        value = base64.b64decode(str(data.get(field) or ""), validate=True)
    except (binascii.Error, ValueError):
        raise VaultError(f"'{field}' is not valid.", 400) from None
    if not value or (size is not None and len(value) != size):
        raise VaultError(f"'{field}' is not valid.", 400)
    return value


def text(data: dict, field: str, max_len: int = 200) -> str:
    value = data.get(field)
    if not isinstance(value, str) or not value.strip() or len(value) > max_len:
        raise VaultError(f"'{field}' is missing.", 400)
    return value.strip()


def password_state(user: User) -> dict:
    """What the browser shows about the person's own Vault password (Design section 9A)."""
    values = store.get_many(["password.min_length", "password.rotation_days", "password.reminder_days"])
    expires = people.password_expires_on(user)
    days_left = (expires - timezone.localdate()).days if expires else None
    return {
        "min_length": values["password.min_length"],
        "rotation_days": values["password.rotation_days"],
        "expires_on": expires.isoformat() if expires else None,
        "days_left": days_left,
        "change_required": days_left is not None and days_left <= 0,
        "remind": days_left is not None and 0 < days_left <= max(values["password.reminder_days"]),
    }


def password_change_required(user: User) -> bool:
    expires = people.password_expires_on(user)
    return expires is not None and expires <= timezone.localdate()


def me_payload(user: User) -> dict:
    return {
        "username": user.username,
        "full_name": user.full_name,
        "email": user.email,
        "role": user.role,
        "role_label": roles_lib.label(user.role),
        "super": user.role == SUPER,
        "mfa_enabled_at": user.mfa_enabled_at.isoformat() if user.mfa_enabled_at else None,
        "idle_minutes": store.get("session.idle_minutes"),
        "reveal_hide_seconds": store.get("reveal.hide_seconds"),
        "can": sorted(actions_of(user)),
        "password": password_state(user),
        "keys": {
            "salt": b64(user.kdf_salt),
            "ops": user.kdf_ops,
            "mem": user.kdf_mem,
            "public_key": b64(user.public_key),
            "enc_private_key": b64(user.enc_private_key),
            "nonce": b64(user.enc_private_key_nonce),
            "key_version": user.key_version,
        },
    }


class Public(VaultAPIView):
    permission_classes = [AllowAny]


@method_decorator(ensure_csrf_cookie, name="dispatch")
class Csrf(Public):
    def get(self, request):
        return Response({"ok": True})


class InviteCheck(Public):
    def post(self, request):
        invite = services.get_invite(text(request.data, "token"))
        services.enforce_rules(request, invite.user, when="first sign-in")
        u = invite.user
        return Response(
            {
                "username": u.username,
                "full_name": u.full_name,
                "kdf": {"salt": b64(u.kdf_salt), "ops": u.kdf_ops, "mem": u.kdf_mem},
                "min_length": store.get("password.min_length"),
            }
        )


class InviteStart(Public):
    def post(self, request):
        invite = services.get_invite(text(request.data, "token"))
        services.enforce_rules(request, invite.user, when="first sign-in")
        uri, key = services.start_setup(invite)
        return Response({"otpauth_uri": uri, "secret": key})


class InviteComplete(Public):
    def post(self, request):
        d = request.data
        invite = services.get_invite(text(d, "token"))
        services.enforce_rules(request, invite.user, when="first sign-in")
        user = services.complete_setup(
            invite,
            auth_key=unb64(d, "auth_key", 32),
            public_key=unb64(d, "public_key", 32),
            enc_private_key=unb64(d, "enc_private_key", 48),
            nonce=unb64(d, "nonce", 24),
            code=str(d.get("code") or ""),
            request=request,
        )
        login(request, user, backend=BACKEND)
        request.session["last_activity"] = time.time()
        record("Signed in", actor=user, target=user.username, detail="After first sign-in setup", request=request)
        return Response(me_payload(user))


class Prelogin(Public):
    def post(self, request):
        name = text(request.data, "username", 60)
        services.enforce_rules(request, name, when="sign-in")
        p = services.prelogin(name)
        return Response({"salt": b64(p["salt"]), "ops": p["ops"], "mem": p["mem"]})


class Login(Public):
    """Step 1: username + auth key. Step 2 (Code) must follow within a few minutes."""

    def post(self, request):
        name = text(request.data, "username", 60)
        services.enforce_rules(request, name, when="sign-in")
        user = services.check_password(name, unb64(request.data, "auth_key", 32), request)
        request.session.cycle_key()
        request.session["mfa_uid"] = user.pk
        request.session["mfa_at"] = time.time()
        return Response({"next": "code"})


class Code(Public):
    def post(self, request):
        uid, started = request.session.get("mfa_uid"), request.session.get("mfa_at")
        if not uid or not started or time.time() - float(started) > settings.VAULT_MFA_STEP_SECONDS:
            request.session.pop("mfa_uid", None)
            raise VaultError("Start again: enter your username and password.", 400)
        user = User.objects.get(pk=uid)
        decision = services.enforce_rules(request, user, when="sign-in")
        user = services.check_code(user, str(request.data.get("code") or ""), request)
        request.session.pop("mfa_uid", None)
        request.session.pop("mfa_at", None)
        login(request, user, backend=BACKEND)
        request.session["last_activity"] = time.time()
        user.save(update_fields=["last_login"])
        record("Signed in", actor=user, target=user.username, request=request)
        if decision.grant is not None:
            note_emergency_use(decision.grant, user, request)
        return Response(me_payload(user))


class Me(VaultAPIView):
    def get(self, request):
        return Response(me_payload(request.user))


class Logout(VaultAPIView):
    def post(self, request):
        record("Signed out", actor=request.user, target=request.user.username, request=request)
        logout(request)
        return Response({"ok": True})


class ChangePassword(VaultAPIView):
    """Changes the person's own Vault password. Other devices are signed out; this one stays in."""

    def post(self, request):
        d = request.data
        user = services.change_password(
            request.user,
            current_auth_key=unb64(d, "current_auth_key", 32),
            new_auth_key=unb64(d, "new_auth_key", 32),
            enc_private_key=unb64(d, "enc_private_key", 48),
            nonce=unb64(d, "nonce", 24),
            code=str(d.get("code") or ""),
            request=request,
        )
        update_session_auth_hash(request, user)
        return Response(me_payload(user))
