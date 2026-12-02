"""Vault users and invites (Design document, sections 8 and 10).

`password` (from AbstractBaseUser) holds an Argon2id hash of the *auth key*. The browser
derives that key from the Vault password, which never reaches the server.
"""

import os

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.utils import timezone
from django.utils.crypto import salted_hmac

STATUS_CHOICES = [("invited", "Invited"), ("active", "Active"), ("inactive", "Inactive")]


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, username: str, email: str, full_name: str, role: str = "member", **extra):
        user = self.model(
            username=username.lower(),
            email=self.normalize_email(email).lower(),
            full_name=full_name,
            role=role,
            kdf_salt=os.urandom(16),
            **extra,
        )
        user.set_unusable_password()
        user.save(using=self._db)
        return user


class User(AbstractBaseUser):
    username = models.CharField(max_length=30, unique=True)
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=120)
    title = models.CharField(max_length=120, blank=True)
    # Key of a row in the `role` table (policy.Role). Roles are set on screen (CR-1).
    role = models.CharField(max_length=20, default="member")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="invited")
    account_ends_on = models.DateField(null=True, blank=True)

    # Key material made in the browser. The server can't open the private key.
    kdf_salt = models.BinaryField(max_length=16)
    kdf_ops = models.PositiveSmallIntegerField(default=3)
    kdf_mem = models.PositiveIntegerField(default=64 * 1024 * 1024)
    public_key = models.BinaryField(max_length=32, null=True, blank=True)
    enc_private_key = models.BinaryField(max_length=64, null=True, blank=True)
    enc_private_key_nonce = models.BinaryField(max_length=24, null=True, blank=True)
    key_version = models.PositiveSmallIntegerField(default=1)
    password_changed_at = models.DateTimeField(null=True, blank=True)

    # 2FA (TOTP). Secrets are encrypted with the app key (common.appcrypto).
    totp_secret_enc = models.BinaryField(null=True, blank=True)
    totp_pending_enc = models.BinaryField(null=True, blank=True)
    totp_last_step = models.BigIntegerField(null=True, blank=True)
    mfa_enabled_at = models.DateTimeField(null=True, blank=True)

    # Lockout (Design section 8).
    failed_count = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    fail_day = models.DateField(null=True, blank=True)
    fail_day_count = models.PositiveSmallIntegerField(default=0)
    admin_locked = models.BooleanField(default=False)

    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    # Groupings and scope (Design sections 8 and 11). Scope is a limit, not access: a custodian still
    # gives each login and ISO approves it. Only Users and Committee members have a scope.
    teams = models.ManyToManyField("masters.Team", blank=True, related_name="members")
    scope_logimax = models.BooleanField(default=False)
    scope_all_clients = models.BooleanField(default=False)
    scope_clients = models.ManyToManyField("masters.Client", blank=True, related_name="+")
    scope_all_categories = models.BooleanField(default=False)
    scope_categories = models.ManyToManyField("masters.Category", blank=True, related_name="+")
    github_username = models.CharField(max_length=39, null=True, blank=True, unique=True)

    # Raised to sign the person out on every device at once (role change, marked inactive).
    session_epoch = models.PositiveIntegerField(default=0)
    left_on = models.DateField(null=True, blank=True)
    left_reason = models.CharField(max_length=300, blank=True)

    USERNAME_FIELD = "username"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = ["email", "full_name"]

    objects = UserManager()

    class Meta:
        ordering = ["full_name"]

    def __str__(self) -> str:
        return f"{self.full_name} ({self.username})"

    @property
    def is_active(self) -> bool:  # used by Django's session auth on every request
        if self.status != "active":
            return False
        return not (self.account_ends_on and self.account_ends_on < timezone.localdate())

    def _get_session_auth_hash(self, secret=None):
        # Django checks this hash on every request. Including the epoch means raising it ends every
        # session of this person, the same way a password change does (Design section 8).
        return salted_hmac(
            "asset-vault.session-auth-hash", f"{self.password}:{self.session_epoch}", secret=secret,
            algorithm="sha256",
        ).hexdigest()

    def end_all_sessions(self) -> None:
        self.session_epoch += 1

    def is_locked(self, now=None) -> bool:
        now = now or timezone.now()
        return self.admin_locked or bool(self.locked_until and self.locked_until > now)


class Invite(models.Model):
    """A single-use link for the first sign-in. Only a SHA-256 hash of the token is stored."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="invites")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    def is_usable(self, now=None) -> bool:
        now = now or timezone.now()
        return self.used_at is None and self.expires_at > now


class PasswordHistory(models.Model):
    """Hashes of earlier auth keys, for the "can't reuse the last N passwords" rule (Design section 9A).

    The salt stays the same when a person changes their password, so the same password gives the
    same auth key, and its Argon2id hash can be checked here without the server ever seeing the password.
    """

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_history")
    auth_hash = models.CharField(max_length=200)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at", "-id"]
