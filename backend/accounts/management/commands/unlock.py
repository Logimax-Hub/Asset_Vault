from django.core.management.base import BaseCommand, CommandError

from accounts.models import User
from audit.log import record


class Command(BaseCommand):
    help = "Unlock an account after failed sign-ins. (A screen for Vault admins comes in a later slice.)"

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)

    def handle(self, *args, username, **options):
        user = User.objects.filter(username=username.lower()).first()
        if user is None:
            raise CommandError(f"No user '{username}'.")
        User.objects.filter(pk=user.pk).update(admin_locked=False, locked_until=None, failed_count=0, fail_day_count=0)
        record("Account unlocked", actor_name="system (command)", target=user.username)
        self.stdout.write(self.style.SUCCESS(f"Unlocked '{user.username}'."))
