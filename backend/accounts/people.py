"""Vault users: create, change, resend invite, unlock, mark inactive (Design section 8; prototype: People).

A new user sees nothing until a custodian gives them a login and ISO approves it. Scope is a limit,
not access. Role changes and marking someone inactive sign them out on every device at once.
"""

import base64
import re
from datetime import date

from django.db import transaction
from django.utils import timezone

from audit.log import record
from common.errors import VaultError
from common.notify import notify_admins_and_iso, notify_super_watchers
from masters import services as masters
from masters.models import Category, Client, Committee, CommitteeMember, Team
from policy import is_super
from policy import roles as roles_lib
from policy.catalog import SUPER
from policy.models import Role
from vaultsettings import access, store

from .models import User
from .services import create_invite, send_invite_email

USERNAME_RE = re.compile(r"^[a-z][a-z0-9._-]{2,29}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
GITHUB_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")


# ---------- reading ----------


def status_of(u: User) -> tuple[str, str]:
    if u.status == "inactive":
        return "inactive", "Left" + (f" {u.left_on.strftime('%d %b %Y')}" if u.left_on else "")
    if u.status == "invited":
        return "invited", "Invite sent · 2FA not set up"
    if not u.is_active:
        return "ended", "Account ended"
    if u.is_locked():
        return "locked", "Locked"
    return "active", "Active"


def scope_text(u: User) -> str:
    if u.role == SUPER:
        return "Everything (Super admin)"
    if u.scope_all_clients:
        c = "All clients"
    else:
        names = [x.name for x in u.scope_clients.all()]
        c = ", ".join(names) if names else "No clients"
    if u.scope_logimax:
        c += " + Logimax assets"
    k = "all categories" if u.scope_all_categories else (
        ", ".join(x.name for x in u.scope_categories.all()) or "no categories")
    return f"{c} · {k}"


def password_expires_on(u: User) -> date | None:
    days = store.get("password.rotation_days")
    if not days or not u.password_changed_at:
        return None
    return timezone.localdate(u.password_changed_at) + timezone.timedelta(days=days)


def user_row(u: User, labels: dict[str, str] | None = None) -> dict:
    st, label = status_of(u)
    labels = labels if labels is not None else roles_lib.names()
    return {
        "username": u.username,
        "full_name": u.full_name,
        "title": u.title,
        "email": u.email,
        "role": u.role,
        "role_label": labels.get(u.role, u.role),
        "super": u.role == SUPER,
        "status": st,
        "status_label": label,
        "groups": [t.name for t in u.teams.all()] + [m.committee.name for m in u.committee_seats.all()],
        "mfa": bool(u.mfa_enabled_at),
        "account_ends_on": u.account_ends_on.isoformat() if u.account_ends_on else None,
        "last_login": u.last_login.isoformat() if u.last_login else None,
    }


def user_detail(u: User) -> dict:
    exp = password_expires_on(u)
    grant = access.live_grant(u)
    return {
        **user_row(u),
        "teams": [t.id for t in u.teams.all()],
        "committees": [
            {"id": m.committee_id, "name": m.committee.name,
             "nda_signed_on": m.nda_signed_on.isoformat() if m.nda_signed_on else None}
            for m in u.committee_seats.select_related("committee")
        ],
        "scope": {
            "logimax": u.scope_logimax,
            "all_clients": u.scope_all_clients,
            "clients": [c.id for c in u.scope_clients.all()],
            "all_categories": u.scope_all_categories,
            "categories": [c.id for c in u.scope_categories.all()],
        },
        "scope_text": scope_text(u),
        "github_username": u.github_username or "",
        "mfa_enabled_at": u.mfa_enabled_at.isoformat() if u.mfa_enabled_at else None,
        "password_changed_at": u.password_changed_at.isoformat() if u.password_changed_at else None,
        "password_expires_on": exp.isoformat() if exp else None,
        "public_key": base64.b64encode(bytes(u.public_key)).decode() if u.public_key else None,
        "left_reason": u.left_reason,
        "created_at": u.created_at.isoformat(),
        "created_by": u.created_by.full_name if u.created_by_id else "setup",
        "emergency_until": grant.ends_at.isoformat() if grant else None,
    }


def form_options(by=None) -> dict:
    """Active roles, with what the form shows for each. Only a Super admin sees the Super admin role."""
    sup = is_super(by)
    return {
        "roles": [
            {"key": r.key, "label": r.name, "hint": r.description, **roles_lib.form_flags(r)}
            for r in Role.objects.filter(active=True)
            if sup or r.key != SUPER
        ],
        "teams": [{"id": t.id, "name": t.name} for t in Team.objects.filter(active=True)],
        "committees": [{"id": c.id, "name": c.name} for c in Committee.objects.filter(active=True)],
        "clients": [{"id": c.id, "name": c.name, "code": c.code} for c in Client.objects.filter(status="active")],
        "categories": [{"id": c.id, "name": c.name} for c in Category.objects.filter(active=True)],
    }


# ---------- checking the form ----------


def _text(d: dict, key: str, label: str, max_len: int, required: bool = True) -> str:
    v = d.get(key)
    v = v.strip() if isinstance(v, str) else ""
    if required and not v:
        raise VaultError(f"Enter the {label}.")
    if len(v) > max_len:
        raise VaultError(f"{label[0].upper() + label[1:]}: up to {max_len} characters.")
    return v


def _ids(d: dict, key: str) -> list[int]:
    v = d.get(key) or []
    if not isinstance(v, list) or any(isinstance(x, bool) or not isinstance(x, int) for x in v):
        raise VaultError("Some choices are not valid. Reload the page.")
    return list(dict.fromkeys(v))


def clean_form(d: dict, existing: User | None, by=None) -> dict:
    out = {"full_name": _text(d, "full_name", "full name", 120)}
    if existing is None:
        un = _text(d, "username", "username", 30).lower()
        if not USERNAME_RE.match(un):
            raise VaultError("Username: 3 to 30 characters (small letters, numbers, dot, dash, underscore), "
                             "starting with a letter.")
        if User.objects.filter(username=un).exists():
            raise VaultError("That username is already taken.")
        out["username"] = un
    email = _text(d, "email", "company email", 254).lower()
    if not EMAIL_RE.match(email):
        raise VaultError("Enter a valid company email.")
    if User.objects.filter(email=email).exclude(pk=getattr(existing, "pk", None)).exists():
        raise VaultError("Another user already has this email.")
    out["email"] = email
    out["title"] = _text(d, "title", "designation", 120, required=False)
    role = d.get("role")
    role_row = Role.objects.filter(key=role, active=True).first() if isinstance(role, str) else None
    if role_row is None and existing is not None and role == existing.role:
        role_row = Role.objects.filter(key=role).first()  # keeps a switched-off role the person already has
    if role_row is None:
        raise VaultError("Choose a role.")
    if role == SUPER and not is_super(by) and not (existing is not None and existing.role == SUPER):
        raise VaultError("Only a Super admin can give the Super admin role.")
    flags = roles_lib.form_flags(role_row)
    out["role"] = role
    ends = d.get("account_ends_on") or None
    if ends:
        try:
            ends = date.fromisoformat(str(ends))
        except ValueError:
            raise VaultError("Account end date is not a date.") from None
        if ends <= timezone.localdate() and (existing is None or existing.account_ends_on != ends):
            raise VaultError("Account end date: pick a date after today.")
    out["account_ends_on"] = ends

    scoped = flags["scoped"]
    team_ids = _ids(d, "teams") if flags["teams"] else []
    if team_ids and Team.objects.filter(pk__in=team_ids, active=True).count() != len(team_ids):
        raise VaultError("A team you picked is not active. Reload the page.")
    out["teams"] = team_ids
    com_ids = _ids(d, "committees") if flags["committees"] else []
    if flags["committees"] and not com_ids:
        raise VaultError("Pick at least one committee.")
    if com_ids and Committee.objects.filter(pk__in=com_ids, active=True).count() != len(com_ids):
        raise VaultError("A committee you picked is not active. Reload the page.")
    out["committees"] = com_ids

    if scoped:
        s = d.get("scope") if isinstance(d.get("scope"), dict) else {}
        sc = {
            "logimax": s.get("logimax") is True,
            "all_clients": s.get("all_clients") is True,
            "clients": [] if s.get("all_clients") is True else _ids(s, "clients"),
            "all_categories": s.get("all_categories") is True,
            "categories": [] if s.get("all_categories") is True else _ids(s, "categories"),
        }
        if not sc["logimax"] and not sc["all_clients"] and not sc["clients"]:
            raise VaultError("Scope: tick Logimax assets, All clients, or at least one client.")
        if not sc["all_categories"] and not sc["categories"]:
            raise VaultError("Scope: tick All categories, or at least one category.")
        if sc["clients"] and Client.objects.filter(pk__in=sc["clients"]).count() != len(sc["clients"]):
            raise VaultError("A client you picked no longer exists. Reload the page.")
        if sc["categories"] and Category.objects.filter(pk__in=sc["categories"]).count() != len(sc["categories"]):
            raise VaultError("A category you picked no longer exists. Reload the page.")
    else:
        sc = {"logimax": False, "all_clients": False, "clients": [], "all_categories": False, "categories": []}
    gh = ""
    if flags["github"]:
        gh = _text(d, "github_username", "GitHub username", 39, required=False)
        if gh and not GITHUB_RE.match(gh):
            raise VaultError("GitHub username: letters, numbers and single dashes, up to 39 characters.")
        if gh and User.objects.filter(github_username__iexact=gh).exclude(pk=getattr(existing, "pk", None)).exists():
            raise VaultError("Another user already has this GitHub username.")
    out["scope"], out["github_username"] = sc, gh or None
    return out


def _apply(u: User, f: dict) -> None:
    u.full_name, u.email, u.title, u.role = f["full_name"], f["email"], f["title"], f["role"]
    u.account_ends_on, u.github_username = f["account_ends_on"], f["github_username"]
    sc = f["scope"]
    u.scope_logimax, u.scope_all_clients = sc["logimax"], sc["all_clients"]
    u.scope_all_categories = sc["all_categories"]
    u.save()
    u.teams.set(f["teams"])
    u.scope_clients.set(sc["clients"])
    u.scope_categories.set(sc["categories"])


def _active_supers_besides(u: User) -> int:
    return sum(1 for x in User.objects.filter(role=SUPER, status="active").exclude(pk=u.pk) if x.is_active)


def _guard_super(u: User, by) -> None:
    """Only a Super admin changes a Super admin's account (CR-1, section 4)."""
    if u.role == SUPER and not is_super(by):
        raise VaultError("Only a Super admin can change a Super admin's account.", 403)


def _alert_super_given(u: User, by) -> None:
    notify_super_watchers(
        f"{u.full_name} was given the Super admin role",
        f"{by.full_name} ({by.username}) gave {u.full_name} ({u.username}) the Super admin role. A Super admin can "
        "reveal every password in the Vault. If you did not expect this, check the audit log at once.",
    )


# ---------- changes ----------


def create_user(d: dict, *, by, request=None) -> User:
    f = clean_form(d, None, by)
    with transaction.atomic():
        u = User.objects.create_user(f["username"], f["email"], f["full_name"], role=f["role"], created_by=by)
        _apply(u, f)
        for cid in f["committees"]:
            CommitteeMember.objects.create(committee_id=cid, user=u)
        record("User created", actor=by, target=u.username, detail=roles_lib.label(u.role), request=request)
        raw = create_invite(u, by=by)
    send_invite_email(u, raw)
    if u.role == SUPER:
        _alert_super_given(u, by)
    return u


def update_user(u: User, d: dict, *, by, request=None) -> User:
    if u.status == "inactive":
        raise VaultError("This person has left. Their record can't be changed.")
    _guard_super(u, by)
    f = clean_form(d, u, by)
    old_role = u.role
    role_changed = f["role"] != old_role
    if u.pk == by.pk and role_changed:
        raise VaultError("You can't change your own role. Ask another Vault admin.")
    if u.pk == by.pk and f["account_ends_on"] and f["account_ends_on"] != u.account_ends_on:
        raise VaultError("You can't set an end date on your own account. Ask another Vault admin.")
    if old_role == SUPER and role_changed and _active_supers_besides(u) == 0:
        raise VaultError("This is the only active Super admin. Make someone else a Super admin first.")
    if f["role"] == SUPER and role_changed and u.pk in (store.get("recovery.holders") or []):
        raise VaultError("This person is a recovery key holder, and a Super admin can't be one (decision D9). "
                         "Choose another key holder in Settings first.")
    with transaction.atomic():
        before = user_detail(u)
        current = set(u.committee_seats.values_list("committee_id", flat=True))
        wanted = set(f["committees"])
        for cid in current - wanted:
            masters.remove_member(Committee.objects.get(pk=cid), u, by=by, request=request)
        _apply(u, f)
        for cid in wanted - current:
            masters.add_member(Committee.objects.get(pk=cid), u, by=by, request=request)
        if role_changed:
            u.end_all_sessions()
            u.save(update_fields=["session_epoch"])
            record("Role changed", actor=by, target=u.username,
                   detail=f"{roles_lib.label(old_role)} → {roles_lib.label(u.role)}; signed out everywhere",
                   request=request)
        after = user_detail(u)
        changed = [label for key, label in (
            ("full_name", "name"), ("email", "email"), ("title", "designation"), ("teams", "teams"),
            ("scope", "scope"), ("github_username", "GitHub username"), ("account_ends_on", "end date"))
            if before[key] != after[key]]
        if changed:
            record("User changed", actor=by, target=u.username, detail=", ".join(changed), request=request)
    if role_changed:
        from assets.services import sync_user

        sync_user(u, by=by, request=request)  # copies held only as Super admin end with the role (D11)
    if role_changed and u.role == SUPER:
        _alert_super_given(u, by)
    elif role_changed and old_role == SUPER:
        notify_super_watchers(f"{u.full_name} is no longer a Super admin",
                              f"{by.full_name} ({by.username}) changed {u.full_name}'s role to "
                              f"{roles_lib.label(u.role)}.")
    return u


def resend_invite(u: User, *, by, request=None) -> None:
    _guard_super(u, by)
    if u.status != "invited":
        raise VaultError("This person has already set up their password and 2FA.")
    raw = create_invite(u, by=by)
    send_invite_email(u, raw)


def unlock(u: User, *, by, request=None) -> None:
    _guard_super(u, by)
    if not u.is_locked() and not u.failed_count:
        raise VaultError("This account is not locked.")
    u.admin_locked, u.locked_until, u.failed_count, u.fail_day_count = False, None, 0, 0
    u.save(update_fields=["admin_locked", "locked_until", "failed_count", "fail_day_count"])
    record("Account unlocked", actor=by, target=u.username, request=request)


def mark_inactive(u: User, reason: str, *, by, request=None) -> list[str]:
    """The leaver step: Vault access ends at once, on every device. Returns warnings for the admin."""
    reason = (reason or "").strip()
    if len(reason) < 3 or len(reason) > 300:
        raise VaultError("Give a reason, for example 'Left the company'.")
    if u.pk == by.pk:
        raise VaultError("You can't mark yourself inactive. Ask another Vault admin.")
    if u.status == "inactive":
        raise VaultError("This person is already inactive.")
    _guard_super(u, by)
    if u.role == SUPER and _active_supers_besides(u) == 0:
        raise VaultError("This is the only active Super admin. Make someone else a Super admin first.")
    warnings = []
    with transaction.atomic():
        for seat in list(u.committee_seats.select_related("committee")):
            c = seat.committee
            masters.remove_member(c, u, by=by, request=request, checked=False)
            left = c.members.count()
            if left < masters.MIN_COMMITTEE:
                warnings.append(f"{c.name} now has {left} member{'s' if left != 1 else ''}. Add a custodian.")
        u.status, u.left_on, u.left_reason = "inactive", timezone.localdate(), reason
        u.end_all_sessions()
        u.save(update_fields=["status", "left_on", "left_reason", "session_epoch"])
        u.invites.filter(used_at__isnull=True).update(expires_at=timezone.now())
        record("Marked inactive", actor=by, target=u.username, detail=reason, request=request)
        from assets.services import sync_user

        sync_user(u, by=by, request=request)  # every sealed copy they held ends now
    notify_admins_and_iso(
        f"{u.full_name} was marked inactive",
        f"{by.full_name} marked {u.full_name} ({u.username}) inactive. Reason: {reason}\n"
        "Their Vault access ended on every device.",
    )
    return warnings
