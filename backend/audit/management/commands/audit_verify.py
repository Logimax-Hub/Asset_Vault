from django.core.management.base import BaseCommand, CommandError

from audit.log import verify_chain
from audit.models import AuditEvent


class Command(BaseCommand):
    help = "Checks that no audit event has been changed or removed (hash chain)."

    def handle(self, *args, **options):
        ok, broken = verify_chain()
        if not ok:
            raise CommandError(f"Audit chain broken at event {broken}.")
        self.stdout.write(self.style.SUCCESS(f"Audit chain intact ({AuditEvent.objects.count()} events)."))
