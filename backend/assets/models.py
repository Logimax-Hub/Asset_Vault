"""Assets, their logins and the sealed keys that open them (Design sections 10 and 13).

The server never holds a readable secret:
- Non-secret values (URL, provider, expiry dates...) are plain JSON, checked against the category's template.
- Each login has its own item key, made in the browser. Its secret fields are stored as XChaCha20-Poly1305
  encrypted text, bound to the login's uid, the field and the key version.
- The item key itself is stored only sealed (X25519 sealed box) to each person who may open it: every active
  Super admin and every custodian on the asset's committee (decision D11). Holders come with the access slice.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

ASSET_OWNERS = [("client", "Client"), ("logimax", "Logimax")]
ASSET_STATUS = [("active", "Active"), ("archived", "Archived")]
GRANT_STATUS = [("active", "Active"), ("ended", "Ended")]
# Why a person has a sealed copy. "holder" (given through approvals) arrives with the access slice.
GRANT_REASONS = [("super_admin", "Super admin"), ("custodian", "Custodian"), ("holder", "Given access")]


class Asset(models.Model):
    category = models.ForeignKey("masters.Category", on_delete=models.PROTECT, related_name="assets")
    owner = models.CharField(max_length=10, choices=ASSET_OWNERS)
    client = models.ForeignKey("masters.Client", null=True, blank=True, on_delete=models.PROTECT, related_name="assets")
    name = models.CharField(max_length=120)
    # Who looks after it: the category's committee when the asset was added (kept if the category changes later).
    committee = models.ForeignKey("masters.Committee", null=True, blank=True, on_delete=models.SET_NULL,
                                  related_name="assets")
    values = models.JSONField(default=dict)  # {"section_key": {"field_key": value}}, non-repeating sections only
    next_expiry = models.DateField(null=True, blank=True)  # earliest tracked expiry date, for sorting and filters
    status = models.CharField(max_length=10, choices=ASSET_STATUS, default="active")
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    archived_at = models.DateTimeField(null=True, blank=True)
    archived_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name="+")
    archive_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        db_table = "asset"
        ordering = ["name", "id"]
        indexes = [models.Index(fields=["category", "status"]), models.Index(fields=["client", "status"])]

    def __str__(self) -> str:
        return self.name


class AssetRow(models.Model):
    """One row of a repeating section that does not hold logins (for example the server's URLs)."""

    asset = models.ForeignKey(Asset, on_delete=models.CASCADE, related_name="rows")
    section_key = models.SlugField(max_length=40)
    sort = models.PositiveIntegerField(default=0)
    values = models.JSONField(default=dict)

    class Meta:
        db_table = "asset_row"
        ordering = ["section_key", "sort", "id"]


class Login(models.Model):
    """One row of the section that holds logins. Each login has its own item key and its own access."""

    asset = models.ForeignKey(Asset, on_delete=models.CASCADE, related_name="logins")
    # Made in the browser before the first save, so the encrypted text can be bound to it.
    uid = models.UUIDField(unique=True, default=uuid.uuid4)
    section_key = models.SlugField(max_length=40)
    label = models.CharField(max_length=120)  # the first field of the row, e.g. "Super Admin"
    values = models.JSONField(default=dict)  # non-secret fields of the row
    privileged = models.BooleanField(default=False)
    sort = models.PositiveIntegerField(default=0)
    key_version = models.PositiveIntegerField(default=1)  # goes up with every new item key
    password_changed_at = models.DateTimeField(null=True, blank=True)
    rotation_days = models.PositiveSmallIntegerField(null=True, blank=True)  # per-login override (D4)
    active = models.BooleanField(default=True)  # removed from the asset: kept for the audit trail, secrets gone
    created_at = models.DateTimeField(default=timezone.now)
    removed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "login"
        ordering = ["sort", "id"]


class LoginSecret(models.Model):
    login = models.ForeignKey(Login, on_delete=models.CASCADE, related_name="secrets")
    field_key = models.SlugField(max_length=40)
    key_version = models.PositiveIntegerField()
    nonce = models.BinaryField(max_length=24)
    ciphertext = models.BinaryField(max_length=16 * 1024)

    class Meta:
        db_table = "login_secret"
        constraints = [models.UniqueConstraint(fields=["login", "field_key"], name="uniq_login_secret")]


class KeyGrant(models.Model):
    """A login's item key, sealed to one person's public key. Ended copies are wiped, the row stays as a record."""

    login = models.ForeignKey(Login, on_delete=models.CASCADE, related_name="grants")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="key_grants")
    key_version = models.PositiveIntegerField()
    sealed_key = models.BinaryField(max_length=96)
    reason = models.CharField(max_length=12, choices=GRANT_REASONS)
    status = models.CharField(max_length=10, choices=GRANT_STATUS, default="active")
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    ended_at = models.DateTimeField(null=True, blank=True)
    end_reason = models.CharField(max_length=120, blank=True)

    class Meta:
        db_table = "key_grant"
        indexes = [models.Index(fields=["user", "status"]), models.Index(fields=["login", "status"])]
