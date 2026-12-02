"""Read and change settings. Every change is in the audit log; a looser one alerts ISO and the admins."""

from typing import Any

from django.db import transaction
from django.utils import timezone

from audit.log import record
from common.notify import notify_admins_and_iso, notify_super_watchers, send_to

from .models import Setting
from .registry import SPECS, SettingError, clean, is_looser

WATCHED = {"alerts.super_admin_emails", "recovery.holders"}


def get(key: str) -> Any:
    row = Setting.objects.filter(key=key).first()
    return row.value if row is not None else SPECS[key].default()


def get_many(keys: list[str] | None = None) -> dict[str, Any]:
    keys = list(SPECS) if keys is None else keys
    stored = {s.key: s.value for s in Setting.objects.filter(key__in=keys)}
    return {k: stored[k] if k in stored else SPECS[k].default() for k in keys}


def _show(value: Any) -> str:
    if isinstance(value, bool):
        return "On" if value else "Off"
    if isinstance(value, list):
        return ", ".join(str(x) for x in value) or "none"
    return str(value)


def save(changes: dict[str, Any], *, by, request=None, extra_check=None) -> list[str]:
    """Checks every value, then saves them together. Returns the keys that changed."""
    if not isinstance(changes, dict) or not changes:
        raise SettingError("Nothing to save.")
    cleaned = {k: clean(k, v) for k, v in changes.items()}
    current = get_many(list(SPECS))
    merged = {**current, **cleaned}
    if merged["access.hours.start"] >= merged["access.hours.end"]:
        raise SettingError("Working hours: the closing time must be after the opening time.")
    if extra_check:
        extra_check(merged, cleaned)
    changed = [k for k, v in cleaned.items() if current[k] != v]
    looser = [k for k in changed if is_looser(k, current[k], cleaned[k])]
    now = timezone.now()
    with transaction.atomic():
        for k in changed:
            Setting.objects.update_or_create(key=k, defaults={"value": cleaned[k], "updated_at": now, "updated_by": by})
            label = SPECS[k].label
            if k == "recovery.holders":
                detail = "Recovery key holders changed"
            elif k == "alerts.super_admin_emails":
                detail = f"Super admin alerts: {_show(current[k])} → {_show(cleaned[k])}"
            else:
                detail = f"{label}: {_show(current[k])} → {_show(cleaned[k])}"
            record("Setting changed", actor=by, target=k, detail=detail, request=request)
    if looser:
        lines = "\n".join(f"- {SPECS[k].label}: {_show(current[k])} → {_show(cleaned[k])}" for k in looser)
        notify_admins_and_iso(
            "A security setting was loosened",
            f"{by.full_name} ({by.username}) changed these settings, which makes the Vault less strict:\n{lines}",
        )
    watched = [k for k in changed if k.startswith("access.") or k in WATCHED]
    if watched:
        # The second-person alert (Design section 11): rule changes reach someone besides the person making them.
        lines = "\n".join(f"- {SPECS[k].label}: {_show(current[k])} → {_show(cleaned[k])}" for k in watched)
        notify_super_watchers("Access rules or alert settings changed",
                              f"{by.full_name} ({by.username}) changed:\n{lines}")
        dropped = set(current["alerts.super_admin_emails"]) - set(merged["alerts.super_admin_emails"])
        if dropped:
            # A removed address hears about it, so nobody is quietly taken off the alerts.
            send_to(dropped, "You were removed from Super admin alerts",
                    f"{by.full_name} ({by.username}) removed your address from the Asset Vault Super admin alerts.")
    return changed
