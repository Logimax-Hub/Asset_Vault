"""Who sees which asset, who may change it, and who must hold a sealed copy of each login's key.

Rules (Design section 11, CR-1 section 3):
- Super admin: everything, no scope.
- Everyone else needs the permission AND the asset inside their scope: the category, and either the client
  (or "All clients") or, for Logimax assets, the Logimax tick. Scope is a limit, not access.
- "Own" roles (CR-1: the User role) see only assets where they were given a login. A role counts as "own"
  when it requests access and can neither edit assets nor reveal in scope. Holders arrive with the access slice.
- Sealed copies (decision D11): every active Super admin and every custodian on the asset's committee, as long
  as they have finished their first sign-in (no public key yet means nothing can be sealed to them).
"""

from django.contrib.auth import get_user_model
from django.db.models import Q

from masters.models import CommitteeMember
from policy import can, is_super
from policy.catalog import SUPER

from .models import Asset, KeyGrant


def _scope_ids(user) -> tuple[set[int], set[int]]:
    cached = getattr(user, "_asset_scope", None)
    if cached is None:
        cached = (set(user.scope_clients.values_list("id", flat=True)),
                  set(user.scope_categories.values_list("id", flat=True)))
        try:
            user._asset_scope = cached
        except AttributeError:
            pass
    return cached


def in_scope(user, *, owner: str, client_id: int | None, category_id: int) -> bool:
    if is_super(user):
        return True
    clients, categories = _scope_ids(user)
    if not (user.scope_all_categories or category_id in categories):
        return False
    if owner == "logimax":
        return bool(user.scope_logimax)
    return bool(user.scope_all_clients or (client_id is not None and client_id in clients))


def asset_in_scope(user, a: Asset) -> bool:
    return in_scope(user, owner=a.owner, client_id=a.client_id, category_id=a.category_id)


def own_only(user) -> bool:
    """CR-1 "Own": sees only the assets where a login was given to the person."""
    if is_super(user):
        return False
    return can(user, "access.request") and not (can(user, "assets.edit") or can(user, "secrets.reveal_scope"))


def visible_assets(user, include_archived: bool = False):
    qs = Asset.objects.all() if include_archived else Asset.objects.filter(status="active")
    if is_super(user):
        return qs
    if not can(user, "assets.view"):
        return qs.none()
    clients, categories = _scope_ids(user)
    q = Q() if user.scope_all_categories else Q(category_id__in=categories)
    owner_q = Q(pk__in=[])
    if user.scope_logimax:
        owner_q |= Q(owner="logimax")
    if user.scope_all_clients:
        owner_q |= Q(owner="client")
    elif clients:
        owner_q |= Q(owner="client", client_id__in=clients)
    qs = qs.filter(q & owner_q)
    if own_only(user):
        held = KeyGrant.objects.filter(user=user, status="active", reason="holder", login__active=True)
        qs = qs.filter(pk__in=held.values("login__asset_id"))
    return qs


def can_view(user, a: Asset) -> bool:
    return visible_assets(user, include_archived=True).filter(pk=a.pk).exists()


def can_edit(user, a: Asset) -> bool:
    return a.status == "active" and can(user, "assets.edit") and asset_in_scope(user, a)


def can_archive(user, a: Asset) -> bool:
    return a.status == "active" and can(user, "assets.archive") and asset_in_scope(user, a)


# ---------- sealed copies ----------


def _ready(u) -> bool:
    return u.is_active and u.public_key is not None and len(bytes(u.public_key)) == 32


def recipients(committee_id: int | None) -> dict[int, tuple[object, str]]:
    """{user_id: (user, reason)} of everyone who must hold a sealed copy of a login on such an asset."""
    User = get_user_model()  # noqa: N806
    out: dict[int, tuple[object, str]] = {}
    for u in User.objects.filter(role=SUPER, status="active"):
        if _ready(u):
            out[u.pk] = (u, "super_admin")
    if committee_id:
        for m in CommitteeMember.objects.filter(committee_id=committee_id).select_related("user"):
            u = m.user
            if u.pk not in out and u.status == "active" and _ready(u):
                out[u.pk] = (u, "custodian")
    return out


def reason_for(user, asset: Asset) -> str | None:
    """Why this person may hold a copy for logins of `asset` now, or None."""
    if not user.is_active:
        return None
    if user.role == SUPER:
        return "super_admin"
    if asset.committee_id and CommitteeMember.objects.filter(committee_id=asset.committee_id, user=user).exists():
        return "custodian"
    return None
