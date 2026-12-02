"""The office-IP and working-hours rules (Design section 7, decisions D3 and D5).

Both are switches in Settings and are checked by the Vault itself: at sign-in, on every API call,
and on every reveal. Emergency access lets one named person past one or both rules for a set time.
It never skips the password, 2FA or any permission.
"""

import ipaddress
from dataclasses import dataclass
from datetime import datetime

from django.utils import timezone

from audit.log import record
from common.errors import VaultError
from common.net import client_ip

from . import store
from .models import AllowedNetwork, EmergencyAccess

DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
RULE_KEYS = [
    "access.office_ip.enabled",
    "access.hours.enabled",
    "access.hours.days",
    "access.hours.start",
    "access.hours.end",
]


@dataclass
class Decision:
    ok: bool
    reason: str | None = None  # "network" or "hours"
    grant: EmergencyAccess | None = None  # set when only emergency access let the person in


def parse_network(text: str):
    """Returns an ip_network, or raises ValueError with a readable message."""
    try:
        net = ipaddress.ip_network((text or "").strip(), strict=False)
    except ValueError:
        raise ValueError("Enter an IP address such as 203.0.113.10, or a range such as 203.0.113.0/29.") from None
    if (net.version == 4 and net.prefixlen < 16) or (net.version == 6 and net.prefixlen < 48):
        raise ValueError("That range is too wide. Use /16 or smaller for IPv4, /48 or smaller for IPv6.")
    return net


def ip_allowed(ip: str | None) -> bool:
    if not ip:
        return False
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for row in AllowedNetwork.objects.all():
        net = ipaddress.ip_network(row.cidr, strict=False)
        if addr.version == net.version and addr in net:
            return True
    return False


def within_hours(rules: dict, now: datetime | None = None) -> bool:
    local = timezone.localtime(now or timezone.now())
    if local.weekday() not in rules["access.hours.days"]:
        return False
    hhmm = local.strftime("%H:%M")
    return rules["access.hours.start"] <= hhmm < rules["access.hours.end"]


def hours_text(rules: dict) -> str:
    days = rules["access.hours.days"]
    if days == list(range(days[0], days[-1] + 1)) and len(days) > 2:
        d = f"{DAY_NAMES[days[0]]}–{DAY_NAMES[days[-1]]}"
    else:
        d = ", ".join(DAY_NAMES[x] for x in days)
    return f"{d}, {rules['access.hours.start']}–{rules['access.hours.end']} India time"


def live_grant(user, now=None) -> EmergencyAccess | None:
    if user is None or not getattr(user, "pk", None):
        return None
    now = now or timezone.now()
    return (
        EmergencyAccess.objects.filter(user=user, ended_at__isnull=True, starts_at__lte=now, ends_at__gt=now)
        .order_by("-ends_at")
        .first()
    )


def evaluate(ip: str | None, user=None, now=None) -> Decision:
    rules = store.get_many(RULE_KEYS)
    net_block = rules["access.office_ip.enabled"] and not ip_allowed(ip)
    hours_block = rules["access.hours.enabled"] and not within_hours(rules, now)
    if not net_block and not hours_block:
        return Decision(True)
    grant = live_grant(user, now)
    if grant and (not net_block or grant.lift_network) and (not hours_block or grant.lift_hours):
        return Decision(True, grant=grant)
    return Decision(False, "network" if net_block and not (grant and grant.lift_network) else "hours")


def message(reason: str) -> str:
    if reason == "network":
        return "The Vault is not available from this network. Ask a Vault admin if you need emergency access."
    rules = store.get_many(RULE_KEYS)
    return f"The Vault is closed now. It is open {hours_text(rules)}. Ask a Vault admin if you need emergency access."


def enforce(request, user=None, *, when: str) -> Decision:
    """Raises a 403 with reason "network" or "hours" when a rule keeps this request out."""
    ip = client_ip(request)
    d = evaluate(ip, user)
    if not d.ok:
        who = getattr(user, "username", "") if user is not None else ""
        record(
            "Access refused",
            actor=user if getattr(user, "pk", None) else None,
            actor_name=who or "",
            target=who,
            detail=f"{'Outside the office network' if d.reason == 'network' else 'Outside working hours'} ({when})",
            request=request,
        )
        raise VaultError(message(d.reason), 403, reason=d.reason)
    return d


def status(request, user=None) -> dict:
    """What the browser may know: whether the rules are on and whether this request is inside them."""
    rules = store.get_many(RULE_KEYS)
    d = evaluate(client_ip(request), user)
    return {
        "office_ip_rule": rules["access.office_ip.enabled"],
        "hours_rule": rules["access.hours.enabled"],
        "hours": hours_text(rules),
        "inside": d.ok and d.grant is None,
        "emergency_until": d.grant.ends_at.isoformat() if d.grant else None,
    }
