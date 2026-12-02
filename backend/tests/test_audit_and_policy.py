"""Audit log is append-only and tamper-evident; permissions are denied by default (Design sections 11, 12)."""

import logging

import pytest

from audit.log import record, verify_chain
from audit.models import AuditEvent
from common.logfilter import RedactSecretsFilter
from policy import can
from policy.catalog import ALL_ACTIONS
from policy.models import Role

from .conftest import Browser
from .test_signin import sign_in

pytestmark = pytest.mark.django_db


def test_chain_verifies_and_detects_edits():
    for i in range(3):
        record("Test", target=f"t{i}")
    assert verify_chain() == (True, None)
    middle = AuditEvent.objects.order_by("id")[1]
    AuditEvent.objects.filter(pk=middle.pk).update(detail="edited")  # bypasses save(), like a raw SQL edit
    ok, broken = verify_chain()
    assert not ok and broken == middle.pk


def test_events_cannot_be_changed_or_deleted_through_the_app():
    event = record("Test")
    event.detail = "changed"
    with pytest.raises(PermissionError):
        event.save()
    with pytest.raises(PermissionError):
        event.delete()


# The starting ticks approved in CR-1 v1.0, section 3. A change here is a change request.
ROLE_MATRIX = {
    "assets.view": {"admin", "iso", "custodian", "mgmt", "member"},
    "assets.edit": {"custodian"},
    "assets.archive": {"custodian"},
    "secrets.reveal_own": {"custodian", "member"},
    "secrets.reveal_scope": {"custodian"},
    "secrets.change": {"custodian"},
    "access.request": {"member"},
    "access.give": {"custodian"},
    "approve.first": {"custodian"},
    "approve.final": {"iso"},
    "access.review": {"custodian"},
    "github.request": {"member"},
    "github.approve": {"custodian"},
    "github.check": {"iso", "mgmt"},
    "github.settings": {"admin"},
    "people.view": {"admin", "iso", "custodian"},
    "people.manage": {"admin"},
    "people.deactivate": {"admin"},
    "exit.run": {"custodian"},
    "masters.clients": {"admin"},
    "masters.categories": {"admin"},
    "masters.committees": {"admin"},
    "masters.teams": {"admin"},
    "settings.rules": {"admin"},
    "emergency.grant": {"admin"},
    "settings.numbers": {"admin"},
    "settings.recovery": set(),
    "reports.compliance": {"iso", "mgmt"},
    "reports.iso": {"iso", "mgmt"},
    "reports.board": {"iso", "mgmt"},
    "audit.view": {"iso"},
    "audit.export": {"iso"},
    "roles.manage": set(),  # Super admin only, never a tick box
}
ROLES = ["super", "admin", "iso", "custodian", "mgmt", "member"]


def test_role_matrix_covers_every_action():
    assert set(ROLE_MATRIX) == set(ALL_ACTIONS), "Add new actions to ROLE_MATRIX (and to CR-1)"


@pytest.mark.parametrize("role", ROLES)
def test_role_matrix(role, make_active_user):
    user, _, _ = make_active_user(f"u{role}", role)
    for action, allowed in ROLE_MATRIX.items():
        assert can(user, action) == (role == "super" or role in allowed), (role, action)


def test_unknown_action_is_denied(make_active_user):
    user, _, _ = make_active_user("boss", "super")
    assert can(user, "anything.else") is False
    assert can(None, "audit.view") is False


def test_switched_off_or_missing_role_has_nothing(make_active_user):
    user, _, _ = make_active_user("lakshmi", "iso")
    Role.objects.filter(key="iso").update(active=False)
    user = type(user).objects.get(pk=user.pk)
    assert can(user, "audit.view") is False
    type(user).objects.filter(pk=user.pk).update(role="gone")
    assert can(type(user).objects.get(pk=user.pk), "audit.view") is False


def test_roles_manage_cannot_be_ticked_even_in_the_database(make_active_user):
    Role.objects.filter(key="admin").update(permissions=["roles.manage", "people.view"])
    user, _, _ = make_active_user("suresh", "admin")
    assert can(user, "people.view") and not can(user, "roles.manage")


@pytest.mark.parametrize(
    "role,status", [("member", 403), ("custodian", 403), ("mgmt", 403), ("admin", 403), ("iso", 200), ("super", 200)]
)
def test_audit_api_by_role(role, status, make_active_user):
    user, auth_key, secret = make_active_user(f"a{role}", role)
    b = Browser()
    assert sign_in(b, user.username, auth_key, secret, offset=1).status_code == 200
    assert b.get("/api/v1/audit/events").status_code == status


def test_log_filter_redacts_secrets():
    rec = logging.LogRecord(
        "x", logging.INFO, __file__, 1, 'payload {"auth_key": "abc123", "username": "ravi"}', (), None
    )
    RedactSecretsFilter().filter(rec)
    assert "abc123" not in rec.getMessage() and "ravi" in rec.getMessage()
