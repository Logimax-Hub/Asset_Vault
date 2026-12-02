from django.core.management.base import BaseCommand, CommandError

from accounts.models import User
from accounts.services import create_invite, invite_link


class Command(BaseCommand):
    help = "Print a new first sign-in link for a user who has not finished setup. Older links stop working."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)

    def handle(self, *args, username, **options):
        user = User.objects.filter(username=username.lower()).first()
        if user is None:
            raise CommandError(f"No user '{username}'.")
        if user.status != "invited":
            raise CommandError(f"'{username}' has already finished setup (status: {user.status}).")
        self.stdout.write(invite_link(create_invite(user)))
