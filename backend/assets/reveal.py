"""Reveal a login, and share existing logins with people who joined later (Design sections 8, 10 and 11).

Reveal: the server hands the person their own sealed copy of the item key and the encrypted fields, only after
a fresh 2FA code and a reason. The browser opens them. Every reveal is in the audit log; a Super admin's reveal
emails the "Super admin alerts" addresses at once (D11), and a privileged login's reveal tells ISO.

Sharing (reseal): when someone becomes a Super admin or joins a committee after logins were saved, they have no
sealed copy yet. A Super admin's browser opens its own copy and seals it to them; the server only checks that
each new copy goes to a person who must hold one.
"""

from django.db import transaction
from django.utils import timezone

from accounts.services import check_code
from audit.log import record
from common.errors import VaultError
from common.notify import notify_actions, notify_super_watchers
from policy import can, is_super
from vaultsettings import store

from . import access
from .models import KeyGrant, Login
from .services import SEAL_BYTES, _b64

REVEAL_ACTION = "Revealed"
SUPER_REVEAL_ACTION = "Revealed (Super admin)"
MAX_RESEAL = 200


def _reason(d: dict) -> str:
    reason = d.get("reason")
    reason = reason.strip() if isinstance(reason, str) else ""
    if len(reason) < 5 or len(reason) > 300:
        raise VaultError("Give a reason (at least 5 characters), for example 'Client asked to reset a user'.")
    return reason


def _my_grant(user, login: Login) -> KeyGrant | None:
    return login.grants.filter(user=user, status="active", key_version=login.key_version).first()


def reveal_allowed(user, login: Login) -> bool:
    """Whether the Reveal button works for this person (a fresh 2FA code is still asked)."""
    if not login.active or not login.secrets.exists():
        return False
    g = _my_grant(user, login)
    if g is None:
        return False
    if is_super(user):
        return True
    a = login.asset
    if can(user, "secrets.reveal_scope") and access.asset_in_scope(user, a):
        return True
    return can(user, "secrets.reveal_own") and g.reason == "holder"


def reveal(login: Login, d: dict, *, by, request=None) -> dict:
    if not isinstance(d, dict):
        raise VaultError("Enter your 2FA code and a reason.")
    if not access.can_view(by, login.asset) or not login.active:
        raise VaultError("Not found. It may have been removed; reload the page.", 404)
    if not reveal_allowed(by, login):
        raise VaultError("You don't hold this login, or your role can't reveal it.", 403)
    reason = _reason(d)
    check_code(by, str(d.get("code") or ""), request)  # fresh 2FA, every time (fixed rule)
    grant = _my_grant(by, login)
    a = login.asset
    sup = is_super(by)
    action = SUPER_REVEAL_ACTION if sup else REVEAL_ACTION
    where = f"{a.name} · {login.label}" + (" (privileged)" if login.privileged else "")
    record(action, actor=by, target=f"login {login.pk}", detail=f"{where} · reason: {reason}"[:500], request=request)
    when = timezone.localtime().strftime("%d %b %Y %H:%M")
    if sup:
        notify_super_watchers(
            f"Super admin reveal: {a.name}",
            f"{by.full_name} ({by.username}) revealed the login \"{login.label}\" of {a.name} "
            f"({a.category.name}, {a.client.name if a.client_id else 'Logimax'}) at {when}.\nReason: {reason}\n"
            "If you did not expect this, check the audit log at once.",
        )
    elif login.privileged:
        notify_actions(
            ("reports.iso",), f"Privileged login revealed: {a.name}",
            f"{by.full_name} ({by.username}) revealed the privileged login \"{login.label}\" of {a.name} at {when}.\n"
            f"Reason: {reason}",
        )
    from .api_json import b64

    labels = {f.key: f.label for s in a.category.sections.all() for f in s.fields.all() if s.key == login.section_key}
    return {
        "uid": str(login.uid),
        "key_version": login.key_version,
        "sealed_key": b64(grant.sealed_key),
        "fields": [{"key": s.field_key, "label": labels.get(s.field_key, s.field_key), "nonce": b64(s.nonce),
                    "ct": b64(s.ciphertext)} for s in login.secrets.filter(key_version=login.key_version)],
        "hide_seconds": store.get("reveal.hide_seconds"),
    }


# ---------- sharing existing logins with new Super admins and custodians ----------


def missing_copies(by) -> tuple[list[dict], int]:
    """Logins this Super admin can share, each with the people who still lack a copy. Returns (items, total)."""
    from .api_json import b64

    items, total = [], 0
    mine = (KeyGrant.objects.filter(user=by, status="active", login__active=True)
            .select_related("login__asset__category", "login__asset__client"))
    recips_by_committee: dict = {}
    for g in mine:
        lg = g.login
        if g.key_version != lg.key_version:
            continue
        cid = lg.asset.committee_id
        if cid not in recips_by_committee:
            recips_by_committee[cid] = access.recipients(cid)
        have = set(lg.grants.filter(status="active", key_version=lg.key_version).values_list("user_id", flat=True))
        missing = [(u, why) for uid, (u, why) in recips_by_committee[cid].items() if uid not in have]
        if not missing:
            continue
        total += 1
        if len(items) < MAX_RESEAL:
            items.append({
                "login": lg.pk, "uid": str(lg.uid), "label": lg.label, "asset": lg.asset.name,
                "key_version": lg.key_version, "sealed_key": b64(g.sealed_key),
                "missing": [{"username": u.username, "full_name": u.full_name, "public_key": b64(u.public_key),
                             "reason": why} for u, why in missing],
            })
    return items, total


def share(d: dict, *, by, request=None) -> int:
    if not is_super(by):
        raise VaultError("Only a Super admin shares logins with new people.", 403)
    copies = d.get("copies") if isinstance(d, dict) else None
    if not isinstance(copies, list) or not copies or len(copies) > MAX_RESEAL * 10:
        raise VaultError("Nothing to share. Reload the page.")
    # Outside the transaction below, so a wrong code still counts towards the lockout.
    check_code(by, str(d.get("code") or ""), request)
    with transaction.atomic():
        return _share(copies, by=by, request=request)


def _share(copies: list, *, by, request=None) -> int:
    made, names = 0, set()
    for c in copies:
        if not isinstance(c, dict):
            raise VaultError("Some copies are not valid. Reload the page.")
        lg = Login.objects.select_for_update().filter(pk=c.get("login"), active=True).select_related("asset").first()
        if lg is None or c.get("key_version") != lg.key_version:
            raise VaultError("A login changed meanwhile. Reload the page and share again.", 409)
        if _my_grant(by, lg) is None:
            raise VaultError("You don't hold one of these logins. Reload the page.", 403)
        recips = {u.username: (u, why) for u, why in access.recipients(lg.asset.committee_id).values()}
        who = recips.get(c.get("username"))
        if who is None:
            raise VaultError("One of the people no longer needs a copy. Reload the page.", 409)
        u, why = who
        if lg.grants.filter(user=u, status="active", key_version=lg.key_version).exists():
            continue
        KeyGrant.objects.create(login=lg, user=u, key_version=lg.key_version, reason=why, created_by=by,
                                sealed_key=_b64(c, "sealed_key", SEAL_BYTES))
        made += 1
        names.add(u.username)
    if made:
        record("Logins shared", actor=by, target=", ".join(sorted(names))[:255],
               detail=f"{made} sealed copies for new Super admins or custodians", request=request)
    return made
