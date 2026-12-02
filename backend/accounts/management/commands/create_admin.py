"""Creates the first Super admin and prints a one-time invite link. Used once, to set up a new Vault (CR-1)."""

from django.core.management.base import BaseCommand, CommandError

from accounts.models import User
from accounts.services import create_invite, invite_link
from audit.log import record
from policy.catalog import SUPER


class Command(BaseCommand):
    help = "Create a Super admin (status: invited) and print their first sign-in link."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)
        parser.add_argument("--email", required=True)
        parser.add_argument("--name", required=True, help="Full name")

    def handle(self, *args, username, email, name, **options):
        username = username.lower().strip()
        if User.objects.filter(username=username).exists():
            raise CommandError(f"User '{username}' already exists. Use `manage.py invite --username {username}`.")
        user = User.objects.create_user(username, email, name, role=SUPER, title="Super admin")
        record("User created", actor_name="system (setup command)", target=username, detail="Super admin")
        raw = create_invite(user)
        self.stdout.write(self.style.SUCCESS(f"Created Super admin '{username}'."))
        self.stdout.write("First sign-in link (valid 48 hours, works once):")
        self.stdout.write(invite_link(raw))
