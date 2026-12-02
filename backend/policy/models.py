"""Roles and the permissions ticked for each (CR-1; Design section 11).

The Super admin role is built in: it has every permission whatever is stored here, and it can't be
edited, switched off or deleted. Other built-in roles can be changed but not deleted.
"""

from django.conf import settings
from django.db import models


class Role(models.Model):
    key = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=60, unique=True)
    description = models.CharField(max_length=300, blank=True)
    permissions = models.JSONField(default=list)
    builtin = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    sort = models.PositiveSmallIntegerField(default=100)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        db_table = "role"
        ordering = ["sort", "name"]

    def __str__(self) -> str:
        return self.name
