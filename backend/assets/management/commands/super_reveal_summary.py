"""Daily summary of Super admin reveals for the second person (Design section 11, decision D11).

Run once a day by the scheduler. It covers the 24 hours before now and is sent even when there were none,
so a missing email is itself a warning.
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from assets.reveal import SUPER_REVEAL_ACTION
from audit.log import record
from audit.models import AuditEvent
from common.notify import notify_super_watchers


class Command(BaseCommand):
    help = "Email the daily summary of Super admin reveals to the Super admin alert addresses."

    def handle(self, *args, **options):
        since = timezone.now() - timedelta(hours=24)
        events = list(AuditEvent.objects.filter(action=SUPER_REVEAL_ACTION, at__gte=since).order_by("at"))
        if events:
            lines = [f"- {timezone.localtime(e.at).strftime('%d %b %H:%M')}  {e.actor_name}: {e.detail}"
                     for e in events]
            body = f"Super admin reveals in the last 24 hours: {len(events)}\n\n" + "\n".join(lines)
        else:
            body = "There were no Super admin reveals in the last 24 hours."
        sent = notify_super_watchers(f"Daily Super admin reveal summary ({len(events)})", body)
        record("Reveal summary sent", actor_name="system (super_reveal_summary)", target="alerts",
               detail=f"{len(events)} reveal(s), {sent} recipient(s)")
        self.stdout.write(f"Sent: {len(events)} reveal(s) to {sent} recipient(s).")
