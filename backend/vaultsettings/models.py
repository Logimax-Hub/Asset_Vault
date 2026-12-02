"""Settings, the office-IP list, emergency access and renewal reminder rules (Design sections 7, 9, 13)."""

from django.conf import settings
from django.db import models
from django.utils import timezone


class Setting(models.Model):
    """One row per changed setting. Keys and defaults live in vaultsettings.registry."""

    key = models.CharField(max_length=60, primary_key=True)
    value = models.JSONField()
    updated_at = models.DateTimeField(default=timezone.now)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "setting"


class AllowedNetwork(models.Model):
    """An entry in the office-IP list: the office static IP now, the VPN range later."""

    cidr = models.CharField(max_length=50, unique=True)
    label = models.CharField(max_length=80)
    added_at = models.DateTimeField(default=timezone.now)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "allowed_network"
        ordering = ["cidr"]


class EmergencyAccess(models.Model):
    """Lets one named person in outside the office network, outside working hours, or both, for a set time."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="emergency_grants")
    lift_network = models.BooleanField(default=False)
    lift_hours = models.BooleanField(default=False)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    reason = models.CharField(max_length=300)
    granted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    granted_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)
    ended_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    last_used_at = models.DateTimeField(null=True, blank=True)
    use_count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "emergency_access"
        ordering = ["-granted_at"]

    def is_live(self, now=None) -> bool:
        now = now or timezone.now()
        return self.ended_at is None and self.starts_at <= now < self.ends_at

    def lifts_text(self) -> str:
        if self.lift_network and self.lift_hours:
            return "office network and working hours"
        return "office network" if self.lift_network else "working hours"


class ReminderRule(models.Model):
    """When and to whom renewal reminders go. A category can pick a rule; an asset can override later."""

    name = models.CharField(max_length=80, unique=True)
    days = models.JSONField(default=list)  # days before expiry, largest first
    to_owner = models.BooleanField(default=True)
    to_custodians = models.BooleanField(default=True)
    to_assigned = models.BooleanField(default=False)
    to_iso = models.BooleanField(default=False)
    via_vault = models.BooleanField(default=True)
    via_email = models.BooleanField(default=True)
    via_pm = models.BooleanField(default=False)
    is_default = models.BooleanField(default=False)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "reminder_rule"
        ordering = ["-is_default", "name"]

    def __str__(self) -> str:
        return self.name
