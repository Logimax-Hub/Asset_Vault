"""Masters: clients, teams, committees, option lists and categories with their templates (Design section 13).

Nothing here is hard-coded in the app: the Vault admin builds categories, their forms and their list
screens. Fields that are in use can only be switched off, never deleted.
"""

from django.conf import settings
from django.db import models
from django.utils import timezone

OWNER_CHOICES = [("client", "Client"), ("logimax", "Logimax"), ("both", "Logimax or client")]
ACCESS_TYPES = ["Shared password", "Shared owner account", "Organisation account access", "API key"]
FIELD_TYPES = [
    ("text", "Text"),
    ("longtext", "Long text"),
    ("number", "Number"),
    ("url", "URL"),
    ("email", "Email"),
    ("phone", "Phone"),
    ("date", "Date"),
    ("dropdown", "Drop-down"),
    ("yesno", "Yes / No"),
    ("person", "Person"),
    ("secret", "Secret"),
    ("secretnote", "Secret note"),
]
SECRET_TYPES = {"secret", "secretnote"}
CLIENT_STATUS = [("active", "Active"), ("inactive", "Inactive")]


# ---------- clients ----------


class Client(models.Model):
    """Matched on the PM client code, so a later PM sync updates the same rows (Design section 13)."""

    code = models.CharField(max_length=30)
    code_key = models.CharField(max_length=30, unique=True)  # code in small letters: unique ignoring capitals
    name = models.CharField(max_length=120)
    name_key = models.CharField(max_length=120, unique=True)
    status = models.CharField(max_length=10, choices=CLIENT_STATUS, default="active")
    source = models.CharField(max_length=20, default="Import")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "client"
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.code})"


class ClientImport(models.Model):
    file_name = models.CharField(max_length=200)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    uploaded_at = models.DateTimeField(default=timezone.now)
    status = models.CharField(max_length=10, default="preview")  # preview, done, cancelled
    done_at = models.DateTimeField(null=True, blank=True)
    added = models.PositiveIntegerField(default=0)
    updated = models.PositiveIntegerField(default=0)
    unchanged = models.PositiveIntegerField(default=0)
    skipped = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "client_import"
        ordering = ["-uploaded_at"]


class ClientImportRow(models.Model):
    batch = models.ForeignKey(ClientImport, on_delete=models.CASCADE, related_name="rows")
    line = models.PositiveIntegerField()
    code = models.CharField(max_length=200, blank=True)
    name = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=40, blank=True)
    action = models.CharField(max_length=10)  # new, update, same, skip
    reason = models.CharField(max_length=200, blank=True)
    changes = models.JSONField(default=list)
    client = models.ForeignKey(Client, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "client_import_row"
        ordering = ["line"]


# ---------- people groupings ----------


class Team(models.Model):
    """Support, Implementation, Development... A template can give a team default access to one login."""

    name = models.CharField(max_length=80, unique=True)
    description = models.CharField(max_length=200, blank=True)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "team"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Committee(models.Model):
    """2 to 3 custodians who look after a client group or category, each with a signed NDA."""

    name = models.CharField(max_length=80, unique=True)
    scope_note = models.CharField(max_length=200, blank=True)  # e.g. "All client assets"
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "committee"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class CommitteeMember(models.Model):
    committee = models.ForeignKey(Committee, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="committee_seats")
    nda_signed_on = models.DateField(null=True, blank=True)
    nda_recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    added_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "committee_member"
        constraints = [models.UniqueConstraint(fields=["committee", "user"], name="uniq_committee_member")]


# ---------- option lists (drop-down values) ----------


class OptionList(models.Model):
    key = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=80)

    class Meta:
        db_table = "option_list"
        ordering = ["name"]


class OptionValue(models.Model):
    option_list = models.ForeignKey(OptionList, on_delete=models.CASCADE, related_name="values")
    value = models.CharField(max_length=80)
    sort = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=True)

    class Meta:
        db_table = "option_value"
        ordering = ["sort", "id"]
        constraints = [models.UniqueConstraint(fields=["option_list", "value"], name="uniq_option_value")]


# ---------- categories and templates ----------


def default_screen() -> dict:
    return {
        "menu": False,
        "label": "",
        "order": 99,
        "desc": "",
        "cols": ["owner", "name", "logins"],
        "filters": [],
        "group": "none",
        "sort": "name",
        "tiles": False,
    }


class Category(models.Model):
    key = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=80, unique=True)
    owner_type = models.CharField(max_length=10, choices=OWNER_CHOICES, default="client")
    access_type = models.CharField(max_length=40, default=ACCESS_TYPES[0])
    product_api = models.BooleanField(default=False)  # our own product: passwords change through its API
    exit_steps = models.JSONField(default=list)  # the exit checklist, one step per item
    active = models.BooleanField(default=True)
    # Mappings
    default_committee = models.ForeignKey(
        Committee, null=True, blank=True, on_delete=models.SET_NULL, related_name="categories"
    )
    reminder_rule = models.ForeignKey(
        "vaultsettings.ReminderRule", null=True, blank=True, on_delete=models.SET_NULL, related_name="categories"
    )
    # Rotation overrides (Design section 9, decision D4). Null means "use the default in Settings".
    rotation_days = models.PositiveSmallIntegerField(null=True, blank=True)
    privileged_rotation_days = models.PositiveSmallIntegerField(null=True, blank=True)
    # Approval steps for giving access (CR-1, decision D12): 1 = first step only, 2 = first + final step.
    approval_steps = models.PositiveSmallIntegerField(default=1)
    screen = models.JSONField(default=default_screen)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "category"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class TemplateSection(models.Model):
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name="sections")
    key = models.SlugField(max_length=40)
    title = models.CharField(max_length=80)
    sort = models.PositiveIntegerField(default=0)
    repeatable = models.BooleanField(default=False)
    holds_logins = models.BooleanField(default=False)  # each row is a login with its own access

    class Meta:
        db_table = "template_section"
        ordering = ["sort", "id"]
        constraints = [models.UniqueConstraint(fields=["category", "key"], name="uniq_section_key")]


class TemplateField(models.Model):
    section = models.ForeignKey(TemplateSection, on_delete=models.CASCADE, related_name="fields")
    key = models.SlugField(max_length=40)
    label = models.CharField(max_length=80)
    type = models.CharField(max_length=12, choices=FIELD_TYPES, default="text")
    option_list = models.ForeignKey(OptionList, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    required = models.BooleanField(default=False)
    track_expiry = models.BooleanField(default=False)
    show_in_list = models.BooleanField(default=False)
    searchable = models.BooleanField(default=False)
    active = models.BooleanField(default=True)  # switched off: kept on old records, hidden on new ones
    sort = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "template_field"
        ordering = ["sort", "id"]
        constraints = [models.UniqueConstraint(fields=["section", "key"], name="uniq_field_key")]

    @property
    def is_secret(self) -> bool:
        return self.type in SECRET_TYPES


class TemplateDefaultLogin(models.Model):
    """A login every new asset of the category starts with, optionally given to a team by default."""

    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name="default_logins")
    label = models.CharField(max_length=80)
    privileged = models.BooleanField(default=False)
    team = models.ForeignKey(Team, null=True, blank=True, on_delete=models.SET_NULL, related_name="default_logins")
    sort = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "template_default_login"
        ordering = ["sort", "id"]
