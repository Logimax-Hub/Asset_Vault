"""Every value a Vault admin can change in Settings (Design sections 7, 8 and 9; decisions D3, D4, D5).

Nothing here is hard-wired: each setting has a default, a check, and a rule that says whether a change
loosens security. A loosening change alerts ISO at once (Design section 7, "Changing the rules").
Values are stored in the `setting` table; a key without a row uses its default.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from django.conf import settings as dj


class SettingError(ValueError):
    """A value a person typed is not allowed. The message is shown to them."""


@dataclass(frozen=True)
class Spec:
    label: str
    default: Callable[[], Any]
    check: Callable[[Any], Any]
    # (old, new) -> True when the change makes the Vault less strict.
    looser: Callable[[Any, Any], bool] | None = None


# ---------- checks ----------


def _int(lo: int, hi: int):
    def check(v):
        if isinstance(v, bool) or not isinstance(v, int):
            raise SettingError("must be a whole number")
        if not lo <= v <= hi:
            raise SettingError(f"must be between {lo} and {hi}")
        return v

    return check


def _bool(v):
    if not isinstance(v, bool):
        raise SettingError("must be on or off")
    return v


_TIME = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def _time(v):
    if not isinstance(v, str) or not _TIME.match(v):
        raise SettingError("must be a time like 08:00")
    return v


def _weekdays(v):
    if not isinstance(v, list) or not v or any(isinstance(d, bool) or not isinstance(d, int) for d in v):
        raise SettingError("pick at least one day")
    if any(d < 0 or d > 6 for d in v):
        raise SettingError("has a day that does not exist")
    return sorted(set(v))


def _days_before(lo: int, hi: int, most: int):
    def check(v):
        if not isinstance(v, list) or not v or any(isinstance(d, bool) or not isinstance(d, int) for d in v):
            raise SettingError("must be a list of days, for example 14, 7, 1")
        if len(v) > most or any(d < lo or d > hi for d in v):
            raise SettingError(f"must be up to {most} numbers between {lo} and {hi}")
        return sorted(set(v), reverse=True)

    return check


def _choice(*options: str):
    def check(v):
        if v not in options:
            raise SettingError("is not one of the choices")
        return v

    return check


def _holders(v):
    if not isinstance(v, list) or any(isinstance(x, bool) or not isinstance(x, int) for x in v):
        raise SettingError("must be a list of people")
    if len(v) not in (0, 3) or len(set(v)) != len(v):
        raise SettingError("must be 3 different people")
    return v


_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _emails(v):
    if not isinstance(v, list) or any(not isinstance(x, str) for x in v):
        raise SettingError("must be a list of email addresses")
    out = list(dict.fromkeys(x.strip().lower() for x in v if x.strip()))
    if len(out) > 10:
        raise SettingError("can have up to 10 addresses")
    bad = [x for x in out if len(x) > 254 or not _EMAIL.match(x)]
    if bad:
        raise SettingError(f"has an address that is not valid: {bad[0]}")
    return out


# ---------- "looser" rules ----------


def _turned_off(old, new):
    return bool(old) and not new


def _higher(old, new):
    return new > old


def _lower(old, new):
    return new < old


def _removed(old, new):
    return bool(set(old) - set(new))


def _period_looser(old, new):
    """A rotation period: 0 means off, so going to 0 or going up is looser."""
    return (old != 0 and new == 0) or (new != 0 and old != 0 and new > old)


# ---------- the settings ----------

SPECS: dict[str, Spec] = {
    # Access rules (section 7)
    "access.office_ip.enabled": Spec(
        "Office-IP rule", lambda: False, _bool, _turned_off
    ),  # switched on after the office IP is added, so a new Vault can't lock everyone out
    "access.hours.enabled": Spec("Working-hours rule", lambda: False, _bool, _turned_off),
    "access.hours.days": Spec(
        "Working days", lambda: [0, 1, 2, 3, 4, 5], _weekdays, lambda o, n: bool(set(n) - set(o))
    ),
    "access.hours.start": Spec("Opens at", lambda: "08:00", _time, lambda o, n: n < o),
    "access.hours.end": Spec("Closes at", lambda: "20:00", _time, lambda o, n: n > o),
    "access.emergency.max_hours": Spec("Longest emergency access (hours)", lambda: 24, _int(1, 24), _higher),
    # Sign-in and sessions (section 8)
    "session.idle_minutes": Spec("Sign out after idle (minutes)", lambda: dj.VAULT_IDLE_MINUTES, _int(1, 60), _higher),
    "lockout.failures": Spec(
        "Failed attempts before a lock", lambda: dj.VAULT_LOCK_AFTER_FAILURES, _int(3, 10), _higher
    ),
    "lockout.minutes": Spec("Lock time (minutes)", lambda: dj.VAULT_LOCK_MINUTES, _int(5, 1440), _lower),
    "lockout.daily_failures": Spec(
        "Failures in one day before an admin must unlock",
        lambda: dj.VAULT_ADMIN_LOCK_AFTER_DAILY_FAILURES,
        _int(5, 50),
        _higher,
    ),
    "invite.hours": Spec("Invite link valid for (hours)", lambda: dj.VAULT_INVITE_HOURS, _int(1, 168), _higher),
    # Vault login passwords (section 9A)
    "password.min_length": Spec("Minimum length", lambda: 12, _int(12, 64), _lower),
    "password.rotation_days": Spec("Change every (days, 0 = off)", lambda: 90, _int(0, 365), _period_looser),
    "password.history_count": Spec("Earlier passwords that can't be used again", lambda: 5, _int(0, 24), _lower),
    "password.reminder_days": Spec("Remind before (days)", lambda: [14, 7, 1], _days_before(1, 60, 5)),
    # Asset passwords (section 9B). Categories and logins can override these.
    "rotation.asset_days": Spec("Asset passwords: change every (days)", lambda: 90, _int(0, 730), _period_looser),
    "rotation.privileged_days": Spec(
        "Privileged logins: change every (days)", lambda: 60, _int(0, 730), _period_looser
    ),
    # Reveal
    "reveal.hide_seconds": Spec("Hide a revealed password after (seconds)", lambda: 30, _int(5, 120), _higher),
    # ISO alert timing
    "alerts.exit_task_days": Spec("Exit task overdue after (days)", lambda: 3, _int(0, 60), _higher),
    "alerts.exit_task_priv_days": Spec("Privileged logins: overdue after (days)", lambda: 1, _int(0, 60), _higher),
    "alerts.escalate_mgmt_days": Spec("Escalate to management after (days)", lambda: 7, _int(1, 90), _higher),
    # Recovery and GitHub
    "recovery.holders": Spec("Recovery key holders", lambda: [], _holders),
    "github.mode": Spec("GitHub access", lambda: "auto", _choice("auto", "manual")),
    # Second-person alerts for the Super admin (Design section 11, D11). Only a Super admin changes it.
    "alerts.super_admin_emails": Spec("Super admin alerts", lambda: [], _emails, _removed),
}

GROUPS: list[tuple[str, str, list[str]]] = [
    ("signin", "Sign-in and sessions", ["session.idle_minutes", "lockout.failures", "lockout.minutes",
                                         "lockout.daily_failures", "invite.hours"]),
    ("password", "Vault login passwords", ["password.min_length", "password.rotation_days",
                                           "password.history_count", "password.reminder_days"]),
    ("rotation", "Asset password rotation", ["rotation.asset_days", "rotation.privileged_days"]),
    ("reveal", "Reveal", ["reveal.hide_seconds"]),
    ("alerts", "ISO alert timing", ["alerts.exit_task_days", "alerts.exit_task_priv_days",
                                     "alerts.escalate_mgmt_days"]),
]


def clean(key: str, value: Any) -> Any:
    spec = SPECS.get(key)
    if spec is None:
        raise SettingError(f"'{key}' is not a setting")
    try:
        return spec.check(value)
    except SettingError as e:
        raise SettingError(f"{spec.label} {e}.") from None


def is_looser(key: str, old: Any, new: Any) -> bool:
    spec = SPECS[key]
    return bool(spec.looser and old != new and spec.looser(old, new))
