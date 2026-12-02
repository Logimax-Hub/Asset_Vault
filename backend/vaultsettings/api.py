"""Settings API. Each setting needs its own permission (CR-1); every change is checked here and in the store,
and audited."""

from django.utils import timezone
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import User
from common.errors import VaultError
from common.net import client_ip
from common.views import VaultAPIView
from policy import Allowed, can
from policy.catalog import SETTINGS_PERMS, SUPER
from policy.roles import names as role_names

from . import access, services, store
from .models import AllowedNetwork, EmergencyAccess, ReminderRule
from .registry import GROUPS, SPECS, SettingError


def needed_for(key: str) -> str:
    """The permission a person needs to change one setting."""
    if key.startswith(("access.office_ip.", "access.hours.", "access.emergency.")):
        return "settings.rules"
    if key == "recovery.holders":
        return "settings.recovery"
    if key == "github.mode":
        return "github.settings"
    if key == "alerts.super_admin_emails":
        return "roles.manage"
    return "settings.numbers"


def _iso(dt):
    return dt.isoformat() if dt else None


def _grant(g: EmergencyAccess, now) -> dict:
    return {
        "id": g.id,
        "username": g.user.username,
        "full_name": g.user.full_name,
        "lift_network": g.lift_network,
        "lift_hours": g.lift_hours,
        "starts_at": _iso(g.starts_at),
        "ends_at": _iso(g.ends_at),
        "reason": g.reason,
        "granted_by": g.granted_by.full_name,
        "ended_at": _iso(g.ended_at),
        "live": g.is_live(now),
        "use_count": g.use_count,
        "last_used_at": _iso(g.last_used_at),
    }


def _rule(r: ReminderRule) -> dict:
    return {
        "id": r.id,
        "name": r.name,
        "days": r.days,
        "is_default": r.is_default,
        **{
            k: getattr(r, k)
            for k in ("to_owner", "to_custodians", "to_assigned", "to_iso", "via_vault", "via_email", "via_pm")
        },
    }


def settings_payload(request) -> dict:
    now = timezone.now()
    values = store.get_many()
    people = User.objects.filter(status="active").order_by("full_name")
    labels = role_names()
    return {
        "values": values,
        "labels": {k: s.label for k, s in SPECS.items()},
        "groups": [{"id": g, "title": t, "keys": keys} for g, t, keys in GROUPS],
        "networks": [
            {"id": n.id, "cidr": n.cidr, "label": n.label, "added_at": _iso(n.added_at)}
            for n in AllowedNetwork.objects.all()
        ],
        "your_ip": client_ip(request),
        "your_ip_allowed": access.ip_allowed(client_ip(request)),
        "hours_text": access.hours_text(values),
        "emergency": [
            _grant(g, now)
            for g in EmergencyAccess.objects.select_related("user", "granted_by").order_by("-granted_at")[:30]
        ],
        "reminder_rules": [_rule(r) for r in ReminderRule.objects.all()],
        "people": [
            {"id": u.id, "username": u.username, "full_name": u.full_name,
             "role_label": labels.get(u.role, u.role), "super": u.role == SUPER}
            for u in people
            if u.is_active
        ],
    }


def _holders_check(merged: dict, cleaned: dict):
    ids = cleaned.get("recovery.holders")
    if ids:
        found = [u for u in User.objects.filter(pk__in=ids) if u.is_active]
        if len(found) != 3:
            raise SettingError("Recovery key holders must be 3 different active Vault users.")
        if any(u.role == SUPER for u in found):
            raise SettingError("A Super admin can't be a recovery key holder (decision D9).")


class AccessStatus(VaultAPIView):
    """Public: tells the sign-in page whether this network and time are inside the rules."""

    permission_classes = [AllowAny]

    def get(self, request):
        user = request.user if getattr(request.user, "is_authenticated", False) else None
        return Response(access.status(request, user))


class SettingsView(VaultAPIView):
    permission_classes = [Allowed(*sorted(SETTINGS_PERMS))]

    def get(self, request):
        return Response(settings_payload(request))

    def post(self, request):
        changes = request.data.get("changes")
        if isinstance(changes, dict):
            for key in changes:
                if key in SPECS and not can(request.user, needed_for(key)):
                    raise VaultError(f"Your role can't change \"{SPECS[key].label}\".", 403)
        rule_check = services.check_rule_switch(request, request.user)

        def both(merged, cleaned):
            rule_check(merged, cleaned)
            _holders_check(merged, cleaned)

        try:
            store.save(changes, by=request.user, request=request, extra_check=both)
        except SettingError as e:
            raise VaultError(str(e)) from None
        return Response(settings_payload(request))


class Networks(VaultAPIView):
    permission_classes = [Allowed("settings.rules")]

    def post(self, request):
        services.add_network(
            str(request.data.get("cidr") or ""), str(request.data.get("label") or ""), by=request.user, request=request
        )
        return Response(settings_payload(request))


class NetworkRemove(VaultAPIView):
    permission_classes = [Allowed("settings.rules")]

    def post(self, request, pk: int):
        services.remove_network(pk, by=request.user, request=request)
        return Response(settings_payload(request))


class Emergency(VaultAPIView):
    permission_classes = [Allowed("emergency.grant")]

    def post(self, request):
        d = request.data
        user = User.objects.filter(username=str(d.get("username") or "").lower()).first()
        if user is None:
            raise VaultError("Choose a person.")
        hours = d.get("hours")
        services.grant_emergency(
            user,
            lift_network=bool(d.get("lift_network")),
            lift_hours=bool(d.get("lift_hours")),
            hours=hours if isinstance(hours, int) else -1,
            reason=str(d.get("reason") or ""),
            by=request.user,
            request=request,
        )
        return Response(settings_payload(request))


class EmergencyEnd(VaultAPIView):
    permission_classes = [Allowed("emergency.grant")]

    def post(self, request, pk: int):
        services.end_emergency(pk, by=request.user, request=request)
        return Response(settings_payload(request))


class ReminderRules(VaultAPIView):
    permission_classes = [Allowed("settings.numbers")]

    def post(self, request):
        services.save_reminder_rule(request.data, pk=None, by=request.user, request=request)
        return Response(settings_payload(request))


class ReminderRuleOne(VaultAPIView):
    permission_classes = [Allowed("settings.numbers")]

    def post(self, request, pk: int):
        services.save_reminder_rule(request.data, pk=pk, by=request.user, request=request)
        return Response(settings_payload(request))


class ReminderRuleRemove(VaultAPIView):
    permission_classes = [Allowed("settings.numbers")]

    def post(self, request, pk: int):
        services.delete_reminder_rule(pk, by=request.user, request=request)
        return Response(settings_payload(request))
