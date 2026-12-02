"""Roles & permissions: read and change the roles table (CR-1). Only a Super admin calls the changes.

Every change is in the audit log and goes to the Super admin alert addresses (Design section 11).
"""

import re

from django.contrib.auth import get_user_model
from django.db import transaction

from audit.log import record
from common.errors import VaultError
from common.notify import notify_super_watchers

from .catalog import (
    BUILTIN_ROLES,
    CUSTODIAN_PERMS,
    DEFAULTS,
    GITHUB_PERMS,
    LABELS,
    SUPER,
    SUPER_ONLY,
    TEAM_PERMS,
    TICKABLE,
    groups,
)
from .models import Role


def seed_roles(apps=None) -> int:
    """Adds any missing built-in role with its starting ticks. Never changes a role that exists."""
    model = apps.get_model("policy", "Role") if apps else Role
    added = 0
    for i, (key, name, description) in enumerate(BUILTIN_ROLES):
        _, created = model.objects.get_or_create(key=key, defaults={
            "name": name, "description": description, "builtin": True, "sort": i * 10,
            "permissions": [] if key == SUPER else sorted(DEFAULTS[key]),
        })
        added += created
    return added


def names() -> dict[str, str]:
    return dict(Role.objects.values_list("key", "name"))


def label(key: str) -> str:
    return names().get(key, key)


def perms_of(role: Role) -> frozenset[str]:
    return TICKABLE if role.key == SUPER else frozenset(role.permissions) & TICKABLE


def form_flags(role: Role) -> dict:
    """What the people form shows for this role, worked out from its permissions."""
    p = perms_of(role)
    sup = role.key == SUPER
    return {
        "super": sup,
        "scoped": not sup,
        "teams": not sup and bool(p & TEAM_PERMS),
        "committees": not sup and bool(p & CUSTODIAN_PERMS),
        "github": bool(p & GITHUB_PERMS),
    }


def flags_for(key: str) -> dict | None:
    role = Role.objects.filter(key=key).first()
    return form_flags(role) if role else None


def is_custodian_role(key: str) -> bool:
    f = flags_for(key)
    return bool(f and f["committees"])


def _users_with(key: str):
    return get_user_model().objects.filter(role=key)


def role_json(r: Role, counts: dict[str, int]) -> dict:
    return {
        "key": r.key,
        "name": r.name,
        "description": r.description,
        "builtin": r.builtin,
        "super": r.key == SUPER,
        "active": r.active,
        "permissions": sorted(perms_of(r)),
        "people": counts.get(r.key, 0),
        "form": form_flags(r),
    }


def payload() -> dict:
    counts: dict[str, int] = {}
    for key in get_user_model().objects.exclude(status="inactive").values_list("role", flat=True):
        counts[key] = counts.get(key, 0) + 1
    return {
        "permissions": groups(),
        "super_only": [{"key": k, "label": v} for k, v in SUPER_ONLY.items()],
        "roles": [role_json(r, counts) for r in Role.objects.all()],
    }


# ---------- checking ----------


def _name(d: dict, current: Role | None) -> str:
    v = d.get("name")
    v = " ".join(v.split()) if isinstance(v, str) else ""
    if not 2 <= len(v) <= 60:
        raise VaultError("Role name: 2 to 60 characters.")
    if Role.objects.filter(name__iexact=v).exclude(pk=getattr(current, "pk", None)).exists():
        raise VaultError("Another role already has this name.")
    return v


def _description(d: dict) -> str:
    v = d.get("description")
    v = v.strip() if isinstance(v, str) else ""
    if len(v) > 300:
        raise VaultError("Description: up to 300 characters.")
    return v


def _permissions(d: dict) -> list[str]:
    v = d.get("permissions")
    if not isinstance(v, list) or any(not isinstance(x, str) for x in v):
        raise VaultError("Some permissions are not valid. Reload the page.")
    if set(v) & set(SUPER_ONLY):
        raise VaultError("Only the Super admin role has Roles & permissions.")
    if set(v) - TICKABLE:
        raise VaultError("Some permissions are not valid. Reload the page.")
    return sorted(set(v))


def _new_key(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:16] or "role"
    key, n = base, 2
    while key == SUPER or Role.objects.filter(key=key).exists():
        key, n = f"{base[:16]}-{n}", n + 1
    return key


def _diff(old: list[str], new: list[str]) -> str:
    added = [LABELS[k] for k in new if k not in old]
    removed = [LABELS[k] for k in old if k not in new]
    parts = []
    if added:
        parts.append("added: " + ", ".join(added))
    if removed:
        parts.append("removed: " + ", ".join(removed))
    return "; ".join(parts)


def _alert(by, what: str) -> None:
    notify_super_watchers(
        "Roles and permissions changed",
        f"{by.full_name} ({by.username}) changed roles and permissions:\n{what}\n"
        "If you did not expect this, check the audit log at once.",
    )


# ---------- changes ----------


def create_role(d: dict, *, by, request=None) -> Role:
    name = _name(d, None)
    desc = _description(d)
    perms = _permissions(d)
    with transaction.atomic():
        r = Role.objects.create(key=_new_key(name), name=name, description=desc, permissions=perms,
                                updated_by=by, sort=1000)
        detail = f"{len(perms)} permissions" + (": " + ", ".join(LABELS[k] for k in perms) if perms else "")
        record("Role added", actor=by, target=name, detail=detail, request=request)
    _alert(by, f"- Role added: {name} ({detail})")
    return r


def update_role(r: Role, d: dict, *, by, request=None) -> Role:
    if r.key == SUPER:
        raise VaultError("The Super admin role is built in. It can't be changed.")
    name = _name(d, r)
    desc = _description(d)
    perms = _permissions(d)
    active = d.get("active", r.active)
    if not isinstance(active, bool):
        raise VaultError("Choose on or off.")
    if r.active and not active and _users_with(r.key).exclude(status="inactive").exists():
        raise VaultError("People still have this role. Give them another role first, in People.")
    changes = []
    if name != r.name:
        changes.append(f"renamed {r.name} → {name}")
    if desc != r.description:
        changes.append("description changed")
    if diff := _diff(r.permissions, perms):
        changes.append(diff)
    if active != r.active:
        changes.append("switched on" if active else "switched off")
    if not changes:
        return r
    with transaction.atomic():
        old_name = r.name
        r.name, r.description, r.permissions, r.active, r.updated_by = name, desc, perms, active, by
        r.save()
        record("Role changed", actor=by, target=old_name, detail="; ".join(changes), request=request)
    _alert(by, f"- {old_name}: " + "; ".join(changes))
    return r


def remove_role(r: Role, *, by, request=None) -> None:
    if r.builtin:
        raise VaultError("Built-in roles can't be removed. Switch it off instead.")
    if _users_with(r.key).exists():
        raise VaultError("People have, or had, this role, so it stays for the records. Switch it off instead.")
    name = r.name
    r.delete()
    record("Role removed", actor=by, target=name, request=request)
    _alert(by, f"- Role removed: {name}")
