"""Adds the built-in roles with their starting ticks (CR-1 v1.0, section 3). Never changes an existing role."""

from django.db import migrations


def seed(apps, schema_editor):
    from policy.catalog import BUILTIN_ROLES, DEFAULTS, SUPER

    role = apps.get_model("policy", "Role")
    for i, (key, name, description) in enumerate(BUILTIN_ROLES):
        role.objects.get_or_create(key=key, defaults={
            "name": name, "description": description, "builtin": True, "sort": i * 10,
            "permissions": [] if key == SUPER else sorted(DEFAULTS[key]),
        })


class Migration(migrations.Migration):
    dependencies = [("policy", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
