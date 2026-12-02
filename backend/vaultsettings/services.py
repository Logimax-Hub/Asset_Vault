"""Changes to the office-IP list, emergency access and reminder rules. Each one is audited."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from audit.log import record
from common.errors import VaultError
from common.net import client_ip
from common.notify import notify_security

from . import access, store
from .models import AllowedNetwork, EmergencyAccess, ReminderRule
from .registry import SettingError

# ---------- office-IP list ----------


def add_network(cidr: str, label: str, *, by, request=None) -> AllowedNetwork:
    try:
        net = access.parse_network(cidr)
    except ValueError as e:
        raise VaultError(str(e)) from None
    label = (label or "").strip()
    if not label or len(label) > 80:
        raise VaultError("Give the entry a name, for example 'Office static IP'.")
    text = str(net) if net.num_addresses > 1 else str(net.network_address)
    if AllowedNetwork.objects.filter(cidr=text).exists():
        raise VaultError("That address is already on the list.")
    row = AllowedNetwork.objects.create(cidr=text, label=label, added_by=by)
    record("Office network added", actor=by, target=text, detail=label, request=request)
    notify_security(
        "An address was added to the office-IP list",
        f"{by.full_name} ({by.username}) added {text} ({label}). Requests from it can now reach the Vault.",
    )
    return row


def remove_network(pk: int, *, by, request=None) -> None:
    row = AllowedNetwork.objects.filter(pk=pk).first()
    if row is None:
        raise VaultError("That entry no longer exists.", 404)
    if store.get("access.office_ip.enabled"):
        others = AllowedNetwork.objects.exclude(pk=pk)
        if not others.exists():
            raise VaultError("Switch the office-IP rule off before removing the last address, or add another first.")
        ip = client_ip(request)
        row_net = access.parse_network(row.cidr)
        if ip and _in(ip, row_net) and not any(_in(ip, access.parse_network(o.cidr)) for o in others):
            raise VaultError("You are connected through this address. Removing it would lock you out.")
    record("Office network removed", actor=by, target=row.cidr, detail=row.label, request=request)
    row.delete()
    notify_security(
        "An address was removed from the office-IP list",
        f"{by.full_name} ({by.username}) removed {row.cidr} ({row.label}) from the office-IP list.",
    )


def _in(ip: str, net) -> bool:
    import ipaddress

    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return a.version == net.version and a in net


def check_rule_switch(request, by):
    """Used when settings are saved: switching a rule on must not lock out the admin who does it."""

    def check(merged: dict, cleaned: dict):
        turning_ip_on = cleaned.get("access.office_ip.enabled") is True
        if turning_ip_on and not AllowedNetwork.objects.exists():
            raise SettingError("Add the office IP to the list before switching the office-IP rule on.")
        if turning_ip_on and not access.ip_allowed(client_ip(request)):
            grant = access.live_grant(by)
            if not (grant and grant.lift_network):
                raise SettingError(
                    "You are not on an address in the list, so switching the rule on now would lock you out. "
                    "Add your current address first."
                )
        if merged["access.hours.enabled"] and cleaned.get("access.hours.enabled") is True:
            if not access.within_hours(merged):
                grant = access.live_grant(by)
                if not (grant and grant.lift_hours):
                    raise SettingError(
                        "It is outside the working hours you set, so switching the rule on now would sign "
                        "everyone out, you included. Do it during working hours."
                    )

    return check


# ---------- emergency access ----------


def grant_emergency(user, *, lift_network: bool, lift_hours: bool, hours: int, reason: str, by, request=None):
    if user.pk == by.pk:
        raise VaultError("Another Vault admin must give you emergency access.")
    if not user.is_active:
        raise VaultError("This person can't sign in, so emergency access would not help.")
    if not (lift_network or lift_hours):
        raise VaultError("Choose what to lift: the office network rule, working hours, or both.")
    most = store.get("access.emergency.max_hours")
    if isinstance(hours, bool) or not isinstance(hours, int) or not 1 <= hours <= most:
        raise VaultError(f"Emergency access lasts from 1 to {most} hours.")
    reason = (reason or "").strip()
    if len(reason) < 5 or len(reason) > 300:
        raise VaultError("Give a reason (at least a few words). It goes to the audit log and to ISO.")
    now = timezone.now()
    with transaction.atomic():
        # A new grant replaces any live one for the same person, so there is only one to follow.
        EmergencyAccess.objects.filter(user=user, ended_at__isnull=True, ends_at__gt=now).update(
            ended_at=now, ended_by=by
        )
        g = EmergencyAccess.objects.create(
            user=user,
            lift_network=lift_network,
            lift_hours=lift_hours,
            starts_at=now,
            ends_at=now + timedelta(hours=hours),
            reason=reason,
            granted_by=by,
        )
    until = timezone.localtime(g.ends_at).strftime("%d %b %Y %H:%M")
    record(
        "Emergency access given",
        actor=by,
        target=user.username,
        detail=f"Lifts {g.lifts_text()} until {until}. Reason: {reason}",
        request=request,
    )
    notify_security(
        f"Emergency access given to {user.full_name}",
        f"{by.full_name} let {user.full_name} ({user.username}) in outside the {g.lifts_text()} until {until} "
        f"India time.\nReason: {reason}\nThe person still needs their password and 2FA. "
        "You will get an email each time they sign in with it.",
    )
    return g


def end_emergency(pk: int, *, by, request=None) -> None:
    g = EmergencyAccess.objects.select_related("user").filter(pk=pk).first()
    if g is None:
        raise VaultError("That emergency access no longer exists.", 404)
    if not g.is_live():
        raise VaultError("This emergency access has already ended.")
    g.ended_at, g.ended_by = timezone.now(), by
    g.save(update_fields=["ended_at", "ended_by"])
    record("Emergency access ended", actor=by, target=g.user.username, detail="Ended early", request=request)


def note_emergency_use(grant: EmergencyAccess, user, request=None) -> None:
    """Each sign-in that only emergency access allowed is logged, and admins and ISO are told."""
    EmergencyAccess.objects.filter(pk=grant.pk).update(last_used_at=timezone.now(), use_count=grant.use_count + 1)
    record(
        "Signed in with emergency access",
        actor=user,
        target=user.username,
        detail=f"Lifts {grant.lifts_text()}",
        request=request,
    )
    notify_security(
        f"{user.full_name} signed in with emergency access",
        f"{user.full_name} ({user.username}) signed in from {client_ip(request) or 'an unknown address'} "
        f"using emergency access (lifts {grant.lifts_text()}), which ends "
        f"{timezone.localtime(grant.ends_at).strftime('%d %b %Y %H:%M')} India time.",
    )


# ---------- reminder rules ----------


def save_reminder_rule(data: dict, *, pk: int | None, by, request=None) -> ReminderRule:
    name = (data.get("name") or "").strip() if isinstance(data.get("name"), str) else ""
    if not name or len(name) > 80:
        raise VaultError("Give the rule a name.")
    days = data.get("days")
    if (
        not isinstance(days, list)
        or not days
        or len(days) > 8
        or any(isinstance(d, bool) or not isinstance(d, int) or not 0 <= d <= 365 for d in days)
    ):
        raise VaultError("Days before expiry: up to 8 numbers from 0 to 365, for example 30, 15, 7, 1.")
    flags = {
        k: bool(data.get(k))
        for k in ("to_owner", "to_custodians", "to_assigned", "to_iso", "via_vault", "via_email", "via_pm")
    }
    if not any(flags[k] for k in ("to_owner", "to_custodians", "to_assigned", "to_iso")):
        raise VaultError("Choose at least one person to send reminders to.")
    if not any(flags[k] for k in ("via_vault", "via_email", "via_pm")):
        raise VaultError("Choose at least one channel.")
    clash = ReminderRule.objects.filter(name__iexact=name)
    if pk:
        clash = clash.exclude(pk=pk)
    if clash.exists():
        raise VaultError("Another rule already has this name.")
    if pk:
        rule = ReminderRule.objects.filter(pk=pk).first()
        if rule is None:
            raise VaultError("That rule no longer exists.", 404)
        action = "Reminder rule changed"
    else:
        rule, action = ReminderRule(), "Reminder rule added"
        rule.is_default = not ReminderRule.objects.exists()
    rule.name, rule.days = name, sorted(set(days), reverse=True)
    for k, v in flags.items():
        setattr(rule, k, v)
    rule.updated_at = timezone.now()
    rule.save()
    record(action, actor=by, target=name, detail="Days " + ", ".join(str(d) for d in rule.days), request=request)
    return rule


def delete_reminder_rule(pk: int, *, by, request=None) -> None:
    rule = ReminderRule.objects.filter(pk=pk).first()
    if rule is None:
        raise VaultError("That rule no longer exists.", 404)
    if rule.is_default:
        raise VaultError("The default rule can't be removed. Edit it instead.")
    from masters.models import Category

    used = list(Category.objects.filter(reminder_rule=rule).values_list("name", flat=True))
    if used:
        raise VaultError("Used by " + ", ".join(used) + ". Point those categories to another rule first.")
    record("Reminder rule removed", actor=by, target=rule.name, request=request)
    rule.delete()
