"""Scheduled job "Working hours" (Design section 13): at closing time, ends open sessions.

Runs every few minutes. It only acts when the working-hours rule is on and the Vault is closed.
People with live emergency access that lifts working hours keep their session.
"""

from django.contrib.sessions.models import Session
from django.core.management.base import BaseCommand
from django.utils import timezone

from accounts.models import User
from audit.log import record
from vaultsettings import access, store


class Command(BaseCommand):
    help = "End open sessions outside working hours, when the working-hours rule is on."

    def handle(self, *args, **options):
        rules = store.get_many(access.RULE_KEYS)
        if not rules["access.hours.enabled"] or access.within_hours(rules):
            self.stdout.write("Working hours: nothing to do.")
            return
        ended = 0
        for s in Session.objects.filter(expire_date__gt=timezone.now()):
            uid = s.get_decoded().get("_auth_user_id")
            if not uid:
                continue
            user = User.objects.filter(pk=uid).first()
            grant = access.live_grant(user) if user else None
            if grant and grant.lift_hours:
                continue
            s.delete()
            ended += 1
            if user:
                record("Signed out (closing time)", actor=user, target=user.username, actor_name="system")
        self.stdout.write(f"Working hours: ended {ended} session(s).")
