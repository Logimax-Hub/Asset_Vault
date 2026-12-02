"""Sign-in rules (Design document, section 8). Views stay thin; the rules live here."""

import base64
import hashlib
import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password as hashers_check_password
from django.contrib.auth.hashers import make_password
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from audit.log import record
from common.appcrypto import derived_key, open_sealed, seal
from common.errors import VaultError
from common.notify import notify_admins
from vaultsettings import access, store

from . import totp
from .models import Invite, PasswordHistory, User

GENERIC_SIGNIN_ERROR = "Wrong username, password or code."
_DUMMY_HASH = make_password("not-a-real-auth-key")


# ---------- invites ----------


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def create_invite(user: User, by: User | None = None) -> str:
    """Returns the raw token (shown or emailed once). Older unused invites for the user stop working."""
    now = timezone.now()
    Invite.objects.filter(user=user, used_at__isnull=True).update(expires_at=now)
    raw = secrets.token_urlsafe(32)
    Invite.objects.create(
        user=user,
        token_hash=_hash_token(raw),
        expires_at=now + timedelta(hours=store.get("invite.hours")),
        created_by=by,
    )
    record("Invite created", actor=by, actor_name="" if by else "system", target=user.username)
    return raw


def invite_link(raw: str) -> str:
    # The token sits after '#', so browsers never send it to a server or put it in a Referer.
    return f"{settings.VAULT_BASE_URL.rstrip('/')}/assets/invite#{raw}"


def send_invite_email(user: User, raw: str) -> None:
    send_mail(
        "Your Asset Vault invite",
        f"Hello {user.full_name},\n\nA Vault account was created for you. Open this link within "
        f"{store.get('invite.hours')} hours to set your Vault password and 2FA:\n\n{invite_link(raw)}\n\n"
        "If you did not expect this, tell the Vault admin.",
        None,
        [user.email],
    )


def get_invite(raw: str) -> Invite:
    invite = Invite.objects.select_related("user").filter(token_hash=_hash_token(raw or "")).first()
    if invite is None or not invite.is_usable() or invite.user.status != "invited":
        raise VaultError("This invite link is not valid or has expired. Ask a Vault admin for a new one.", 400)
    return invite


def start_setup(invite: Invite) -> tuple[str, str]:
    """Makes a new 2FA secret for the person to scan. Returns (otpauth URI, base32 key)."""
    user = invite.user
    secret = totp.new_secret()
    user.totp_pending_enc = seal(secret, f"totp-pending:{user.pk}")
    user.save(update_fields=["totp_pending_enc"])
    return totp.otpauth_uri(secret, user.username), totp.b32(secret)


@transaction.atomic
def complete_setup(
    invite: Invite, *, auth_key: bytes, public_key: bytes, enc_private_key: bytes, nonce: bytes, code: str, request=None
) -> User:
    user = User.objects.select_for_update().get(pk=invite.user_id)
    if not user.totp_pending_enc:
        raise VaultError("Start the 2FA step again.", 400)
    secret = open_sealed(user.totp_pending_enc, f"totp-pending:{user.pk}")
    step = totp.match(secret, code, None)
    if step is None:
        raise VaultError("That 2FA code is not right. Check the time on your phone and try the next code.", 400)
    now = timezone.now()
    user.set_password(_b64key(auth_key))
    user.public_key, user.enc_private_key, user.enc_private_key_nonce = public_key, enc_private_key, nonce
    user.totp_secret_enc = seal(secret, f"totp:{user.pk}")
    user.totp_pending_enc = None
    user.totp_last_step = step
    user.mfa_enabled_at = now
    user.password_changed_at = now
    user.status = "active"
    user.save()
    Invite.objects.filter(pk=invite.pk).update(used_at=now)
    record("First sign-in: password and 2FA set up", actor=user, target=user.username, request=request)
    return user


# ---------- office-IP and working-hours rules ----------


def enforce_rules(request, user_or_name, *, when: str) -> access.Decision:
    """Refuses the request (403, reason "network" or "hours") when a rule in Settings keeps it out.

    Checked before the password, so nobody outside the rules can even try one. Emergency access is
    per person, so an active grant for the named user lets them on to the password and 2FA steps.
    """
    user = user_or_name
    if not isinstance(user_or_name, User):
        user = User.objects.filter(username=(user_or_name or "").lower()).first()
    if user is not None and not user.is_active and user.status != "invited":
        user = None
    return access.enforce(request, user, when=when)


# ---------- sign-in ----------


def prelogin(username: str) -> dict:
    """Salt and Argon2id settings for the browser. Unknown names get a fake salt that looks the same."""
    user = User.objects.filter(username=(username or "").lower()).first()
    if user is not None and user.is_active:
        return {"salt": bytes(user.kdf_salt), "ops": user.kdf_ops, "mem": user.kdf_mem}
    fake = hmac.new(derived_key("prelogin-salt"), (username or "").lower().encode(), hashlib.sha256).digest()[:16]
    return {"salt": fake, "ops": settings.VAULT_KDF_OPS, "mem": settings.VAULT_KDF_MEM}


def check_password(username: str, auth_key: bytes, request=None) -> User:
    """Step 1 of sign-in. Raises a generic error unless the auth key is right and the account may sign in."""
    user = User.objects.filter(username=(username or "").lower()).first()
    if user is None or not user.is_active:
        _constant_time_dummy(auth_key)  # same Argon2 cost as a real check, so timing doesn't reveal names
        record("Sign-in refused", actor_name=(username or "")[:30], detail="Unknown or not active", request=request)
        raise VaultError(GENERIC_SIGNIN_ERROR, 400)
    ok = user.check_password(_b64key(auth_key))
    if user.is_locked():
        if ok:
            raise VaultError(_locked_message(user), 423)
        raise VaultError(GENERIC_SIGNIN_ERROR, 400)
    if not ok:
        register_failure(user, "password", request)
        raise VaultError(GENERIC_SIGNIN_ERROR, 400)
    return user


def check_code(user: User, code: str, request=None) -> User:
    """Step 2 of sign-in, and the fresh 2FA check before a reveal."""
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user.pk)
        if not user.is_active:
            raise VaultError(GENERIC_SIGNIN_ERROR, 400)
        if user.is_locked():
            raise VaultError(_locked_message(user), 423)
        secret = open_sealed(user.totp_secret_enc, f"totp:{user.pk}")
        step = totp.match(secret, code, user.totp_last_step)
        if step is not None:
            user.totp_last_step = step
            user.failed_count = 0
            user.save(update_fields=["totp_last_step", "failed_count"])
            return user
    # Recorded outside the transaction above: raising inside it would roll the failure back.
    register_failure(user, "2FA code", request)
    raise VaultError(GENERIC_SIGNIN_ERROR, 400)


def register_failure(user: User, what: str, request=None) -> None:
    now = timezone.now()
    today = timezone.localdate(now)
    with transaction.atomic():
        u = User.objects.select_for_update().get(pk=user.pk)
        if u.fail_day != today:
            u.fail_day, u.fail_day_count = today, 0
        u.failed_count += 1
        u.fail_day_count += 1
        locked = None
        rules = store.get_many(["lockout.failures", "lockout.minutes", "lockout.daily_failures"])
        if u.fail_day_count >= rules["lockout.daily_failures"]:
            u.admin_locked = True
            locked = "Locked until a Vault admin unlocks it"
        elif u.failed_count >= rules["lockout.failures"]:
            u.locked_until = now + timedelta(minutes=rules["lockout.minutes"])
            u.failed_count = 0
            locked = f"Locked for {rules['lockout.minutes']} minutes"
        u.save(update_fields=["failed_count", "fail_day", "fail_day_count", "admin_locked", "locked_until"])
    record("Sign-in failed", actor=u, target=u.username, detail=f"Wrong {what}", request=request)
    if locked:
        record("Account locked", actor=u, target=u.username, detail=locked, request=request)
        notify_admins(
            f"Vault account locked: {u.username}",
            f"{u.full_name} ({u.username}): {locked}, after repeated failed sign-ins.",
        )


def _locked_message(user: User) -> str:
    if user.admin_locked:
        return "This account is locked. Ask a Vault admin to unlock it."
    until = timezone.localtime(user.locked_until).strftime("%H:%M")
    return f"This account is locked until {until} after too many failed attempts."


def _b64key(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def _constant_time_dummy(auth_key: bytes) -> None:
    hashers_check_password(_b64key(auth_key or b"x"), _DUMMY_HASH)


# ---------- changing the Vault password (Design section 9A) ----------


def change_password(
    user: User, *, current_auth_key: bytes, new_auth_key: bytes, enc_private_key: bytes, nonce: bytes, code: str,
    request=None,
) -> User:
    """The browser re-locks the same private key with the new password. Nothing else is re-encrypted.

    The checks run outside a transaction, so a wrong password or code still counts towards the lockout.
    """
    if user.is_locked():
        raise VaultError(_locked_message(user), 423)
    if not user.check_password(_b64key(current_auth_key)):
        register_failure(user, "password", request)
        raise VaultError("Your current Vault password is not right.", 400)
    check_code(user, code, request)
    new = _b64key(new_auth_key)
    keep = store.get("password.history_count")
    if user.check_password(new):
        raise VaultError("Choose a new password, not the one you use now.", 400)
    if keep > 1:
        for h in user.password_history.all()[: keep - 1]:
            if hashers_check_password(new, h.auth_hash):
                raise VaultError(f"You used this password before. It can't be one of your last {keep}.", 400)
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user.pk)
        PasswordHistory.objects.create(user=user, auth_hash=user.password)
        old_ids = list(user.password_history.values_list("id", flat=True)[24:])
        if old_ids:
            PasswordHistory.objects.filter(id__in=old_ids).delete()
        user.set_password(new)
        user.enc_private_key, user.enc_private_key_nonce = enc_private_key, nonce
        user.password_changed_at = timezone.now()
        user.save()
        record("Vault password changed", actor=user, target=user.username, detail="Signed out on other devices",
               request=request)
    return user
