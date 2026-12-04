"""Every API endpoint, every role (Design section 11): "A new API endpoint without a permission fails CI."

ENDPOINTS lists each route with, per method, the permission (or any of several) it needs. "public" routes
work without signing in; "self" routes need only a signed-in person. The roles allowed are worked out from
the built-in roles' starting ticks (CR-1), so a route missing from this table fails
test_every_route_is_in_the_matrix.
"""

import re

import pytest
from django.urls import URLPattern, URLResolver, get_resolver

from policy.catalog import ALL_ACTIONS, DEFAULTS, SETTINGS_PERMS, SUPER

pytestmark = pytest.mark.django_db

ROLES = (SUPER, "admin", "iso", "custodian", "mgmt", "member")
SETTINGS_ANY = tuple(sorted(SETTINGS_PERMS))

ENDPOINTS: dict[str, dict[str, object]] = {
    # sign-in and self-service
    "api/v1/auth/access": {"GET": "public"},
    "api/v1/auth/csrf": {"GET": "public"},
    "api/v1/auth/invite/check": {"POST": "public"},
    "api/v1/auth/invite/start": {"POST": "public"},
    "api/v1/auth/invite/complete": {"POST": "public"},
    "api/v1/auth/prelogin": {"POST": "public"},
    "api/v1/auth/login": {"POST": "public"},
    "api/v1/auth/code": {"POST": "public"},
    "api/v1/auth/me": {"GET": "self"},
    "api/v1/auth/logout": {"POST": "self"},
    "api/v1/auth/password": {"POST": "self"},
    # audit
    "api/v1/audit/events": {"GET": "audit.view"},
    # people
    "api/v1/people/": {"GET": "people.view", "POST": "people.manage"},
    "api/v1/people/options": {"GET": "people.manage"},
    "api/v1/people/<username>": {"GET": "people.view", "POST": "people.manage"},
    "api/v1/people/<username>/invite": {"POST": "people.manage"},
    "api/v1/people/<username>/unlock": {"POST": "people.manage"},
    "api/v1/people/<username>/deactivate": {"POST": "people.deactivate"},
    # roles and permissions (Super admin only)
    "api/v1/roles/": {"GET": "roles.manage", "POST": "roles.manage"},
    "api/v1/roles/<key>": {"POST": "roles.manage"},
    "api/v1/roles/<key>/remove": {"POST": "roles.manage"},
    # masters
    "api/v1/masters/clients": {"GET": "masters.clients"},
    "api/v1/masters/clients/import": {"POST": "masters.clients"},
    "api/v1/masters/clients/import/<pk>": {"GET": "masters.clients"},
    "api/v1/masters/clients/import/<pk>/confirm": {"POST": "masters.clients"},
    "api/v1/masters/clients/import/<pk>/cancel": {"POST": "masters.clients"},
    "api/v1/masters/clients/template.csv": {"GET": "masters.clients"},
    "api/v1/masters/clients/export.csv": {"GET": "masters.clients"},
    "api/v1/masters/categories": {"GET": "masters.categories", "POST": "masters.categories"},
    "api/v1/masters/categories/<key>": {"GET": "masters.categories", "POST": "masters.categories"},
    "api/v1/masters/categories/<key>/screen": {"POST": "masters.categories"},
    "api/v1/masters/categories/<key>/active": {"POST": "masters.categories"},
    "api/v1/masters/committees": {"GET": "masters.committees", "POST": "masters.committees"},
    "api/v1/masters/committees/<pk>": {"POST": "masters.committees"},
    "api/v1/masters/committees/<pk>/members": {"POST": "masters.committees"},
    "api/v1/masters/committees/<pk>/members/<username>/remove": {"POST": "masters.committees"},
    "api/v1/masters/committees/<pk>/members/<username>/nda": {"POST": "masters.committees"},
    "api/v1/masters/teams": {"GET": "masters.teams", "POST": "masters.teams"},
    "api/v1/masters/teams/<pk>": {"POST": "masters.teams"},
    "api/v1/masters/options": {"GET": "masters.teams", "POST": "masters.teams"},
    "api/v1/masters/options/<key>/values": {"POST": "masters.teams"},
    "api/v1/masters/options/values/<pk>": {"POST": "masters.teams"},
    # settings: the page needs any settings permission; each setting then checks its own
    "api/v1/settings/": {"GET": SETTINGS_ANY, "POST": SETTINGS_ANY},
    "api/v1/settings/networks": {"POST": "settings.rules"},
    "api/v1/settings/networks/<pk>/remove": {"POST": "settings.rules"},
    "api/v1/settings/emergency": {"POST": "emergency.grant"},
    "api/v1/settings/emergency/<pk>/end": {"POST": "emergency.grant"},
    "api/v1/settings/reminders": {"POST": "settings.numbers"},
    "api/v1/settings/reminders/<pk>": {"POST": "settings.numbers"},
    "api/v1/settings/reminders/<pk>/remove": {"POST": "settings.numbers"},
    # assets (Slice 3); each object is also checked against the person's scope
    "api/v1/assets/": {"GET": "assets.view", "POST": "assets.edit"},
    "api/v1/assets/menu": {"GET": "assets.view"},
    "api/v1/assets/form-options": {"GET": "assets.edit"},
    "api/v1/assets/share": {"GET": "roles.manage", "POST": "roles.manage"},
    "api/v1/assets/<pk>": {"GET": "assets.view", "POST": "assets.edit"},
    "api/v1/assets/<pk>/archive": {"POST": "assets.archive"},
    "api/v1/assets/logins/<pk>/reveal": {"POST": ("secrets.reveal_own", "secrets.reveal_scope")},
}


def allowed_roles(spec) -> set[str]:
    actions = (spec,) if isinstance(spec, str) else spec
    assert set(actions) <= ALL_ACTIONS, actions
    return {SUPER} | {r for r, perms in DEFAULTS.items() if perms & set(actions) and r != SUPER}


def _routes(patterns, prefix=""):
    for p in patterns:
        if isinstance(p, URLResolver):
            yield from _routes(p.url_patterns, prefix + str(p.pattern))
        elif isinstance(p, URLPattern):
            yield re.sub(r"<(?:\w+:)?(\w+)>", r"<\1>", prefix + str(p.pattern))


def test_every_route_is_in_the_matrix():
    routes = set(_routes(get_resolver().url_patterns))
    assert routes - set(ENDPOINTS) == set(), "Add the new route(s) to ENDPOINTS with the roles that may call them"
    assert set(ENDPOINTS) - routes == set(), "ENDPOINTS lists a route that no longer exists"


def _url(route: str) -> str:
    return "/" + route.replace("<username>", "nobody").replace("<pk>", "999999").replace("<key>", "nope")


@pytest.mark.parametrize("role", ROLES)
def test_every_role_against_every_endpoint(role, signed_in):
    b = signed_in(f"x{role}", role)
    for route, methods in ENDPOINTS.items():
        for method, allowed in methods.items():
            if allowed in ("public", "self") or route.endswith(("/logout", "/password")):
                continue
            url = _url(route)
            r = b.get(url) if method == "GET" else b.post(url, {})
            if role in allowed_roles(allowed):
                assert r.status_code != 403, (role, method, route, r.content[:200])
            else:
                assert r.status_code == 403, (role, method, route, r.status_code)


def test_signed_out_gets_401_everywhere(db):
    from .conftest import Browser

    b = Browser()
    for route, methods in ENDPOINTS.items():
        for method, allowed in methods.items():
            if allowed == "public":
                continue
            url = _url(route)
            r = b.get(url) if method == "GET" else b.post(url, {})
            assert r.status_code == 401, (method, route, r.status_code)
