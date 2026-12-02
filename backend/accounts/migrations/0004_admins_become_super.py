"""Before CR-1 the Vault admin was the top role. Existing Vault admins become Super admins, so the Vault
always has at least one. A Super admin can then move anyone back to Vault admin on the People page."""

from django.db import migrations


def forward(apps, schema_editor):
    apps.get_model("accounts", "User").objects.filter(role="admin").update(role="super")


def back(apps, schema_editor):
    apps.get_model("accounts", "User").objects.filter(role="super").update(role="admin")


class Migration(migrations.Migration):
    dependencies = [("accounts", "0003_alter_user_role"), ("policy", "0002_seed_roles")]
    operations = [migrations.RunPython(forward, back)]
