"""The one place that decides what a person may do (Design section 11, changed by CR-1).

Every API view asks `can(user, action)`. The list of actions is in `policy.catalog`; which role has
which action is in the `role` table. Anything not allowed is denied: an unknown action, a missing or
switched-off role, or a person who can't sign in. The Super admin role has every action.
Later slices add scope checks (client, category, Logimax) and per-login holder checks.
"""

from rest_framework.permissions import BasePermission

from .catalog import ALL_ACTIONS, SUPER, TICKABLE


def role_of(user):
    """The person's Role row, kept on the user object for the rest of the request."""
    from .models import Role

    key = getattr(user, "role", None)
    cached = getattr(user, "_vault_role", None)
    if cached is not None and cached.key == key:
        return cached
    role = Role.objects.filter(key=key).first() if key else None
    try:
        user._vault_role = role
    except AttributeError:
        pass
    return role


def is_super(user) -> bool:
    return bool(user is not None and getattr(user, "role", None) == SUPER and getattr(user, "is_active", False))


def actions_of(user) -> frozenset[str]:
    if user is None or not getattr(user, "is_authenticated", False) or not user.is_active:
        return frozenset()
    role = role_of(user)
    if role is None or not role.active:
        return frozenset()
    if role.key == SUPER:
        return ALL_ACTIONS
    return frozenset(role.permissions) & TICKABLE


def can(user, action: str, obj=None) -> bool:
    return action in actions_of(user)


def can_any(user, actions) -> bool:
    return bool(actions_of(user) & frozenset(actions))


def Allowed(*actions: str):  # noqa: N802 - reads like a permission class in views
    """Allows the call when the person has any one of `actions`."""

    class _Allowed(BasePermission):
        message = "Your role can't do this."

        def has_permission(self, request, view):
            return can_any(request.user, actions)

    _Allowed.__name__ = f"Allowed[{'|'.join(actions)}]"
    return _Allowed
