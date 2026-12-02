"""CR-1: roles and permissions set on screen, the built-in Super admin, and the rules that stay fixed."""

import pytest
from django.core import mail

from accounts.models import User
from audit.models import AuditEvent
from policy import can
from policy.models import Role

from .test_people import masters_data, member_form  # noqa: F401 - fixture used below

pytestmark = pytest.mark.django_db


@pytest.fixture
def boss(signed_in):
    return signed_in("akila", "super")


def roles(b):
    return {r["key"]: r for r in b.get("/api/v1/roles/").json()["roles"]}


# ---------- the roles screen ----------


def test_super_admin_sees_every_role_and_permission(boss):
    body = boss.get("/api/v1/roles/").json()
    keys = [r["key"] for r in body["roles"]]
    assert keys[:6] == ["super", "admin", "iso", "custodian", "mgmt", "member"]
    assert body["roles"][0]["super"] and len(body["roles"][0]["permissions"]) == 32
    assert [g["group"] for g in body["permissions"]][0] == "Assets and passwords"
    assert body["super_only"][0]["key"] == "roles.manage"


def test_add_a_role_and_its_people_get_exactly_its_ticks(boss, make_active_user):
    mail.outbox.clear()
    r = boss.post("/api/v1/roles/", {"name": "Support lead", "description": "Leads support",
                                     "permissions": ["people.view", "approve.first", "assets.view"]})
    assert r.status_code == 200, r.content
    role = roles(boss)["support-lead"]
    assert role["form"] == {"super": False, "scoped": True, "teams": False, "committees": True, "github": False}
    User.objects.filter(username="akila").update(email="akila@example.com")
    user, _, _ = make_active_user("priya", "support-lead")
    assert can(user, "people.view") and can(user, "approve.first") and not can(user, "people.manage")
    assert AuditEvent.objects.filter(action="Role added", target="Support lead").exists()
    assert any("Roles and permissions changed" in m.subject for m in mail.outbox)


def test_change_ticks_and_the_audit_log_says_what_changed(boss, make_active_user):
    user, _, _ = make_active_user("mohan", "mgmt")
    mgmt = roles(boss)["mgmt"]
    perms = [p for p in mgmt["permissions"] if p != "reports.board"] + ["audit.view"]
    r = boss.post("/api/v1/roles/mgmt", {**mgmt, "permissions": perms})
    assert r.status_code == 200, r.content
    user = User.objects.get(pk=user.pk)
    assert can(user, "audit.view") and not can(user, "reports.board")
    ev = AuditEvent.objects.filter(action="Role changed", target="Management").latest("id")
    assert "added: Audit log" in ev.detail and "removed: Board report" in ev.detail


@pytest.mark.parametrize("change,message", [
    ({"permissions": ["roles.manage"]}, "Only the Super admin role"),
    ({"permissions": ["no.such"]}, "not valid"),
    ({"name": "x"}, "2 to 60"),
    ({"name": "Vault admin"}, "already has this name"),
])
def test_role_changes_are_checked(boss, change, message):
    iso = roles(boss)["iso"]
    r = boss.post("/api/v1/roles/iso", {**iso, **change})
    assert r.status_code == 400 and message in r.json()["error"]


def test_super_admin_role_cannot_be_changed_switched_off_or_removed(boss):
    sup = roles(boss)["super"]
    r = boss.post("/api/v1/roles/super", {**sup, "permissions": []})
    assert r.status_code == 400 and "built in" in r.json()["error"]
    r = boss.post("/api/v1/roles/super", {**sup, "active": False})
    assert r.status_code == 400
    assert boss.post("/api/v1/roles/super/remove").status_code == 400
    assert Role.objects.get(key="super").active


def test_a_role_in_use_cannot_be_switched_off_and_builtins_cannot_be_removed(boss, make_active_user):
    make_active_user("arun", "member")
    member = roles(boss)["member"]
    r = boss.post("/api/v1/roles/member", {**member, "active": False})
    assert r.status_code == 400 and "still have this role" in r.json()["error"]
    r = boss.post("/api/v1/roles/member/remove")
    assert r.status_code == 400 and "Switch it off" in r.json()["error"]


def test_unused_custom_role_can_be_removed_but_not_one_that_was_used(boss, make_active_user):
    boss.post("/api/v1/roles/", {"name": "Auditor", "permissions": ["audit.view"]})
    boss.post("/api/v1/roles/", {"name": "Temp", "permissions": []})
    make_active_user("ext", "auditor")
    assert boss.post("/api/v1/roles/temp/remove").status_code == 200
    assert boss.post("/api/v1/roles/auditor/remove").status_code == 400
    assert set(roles(boss)) >= {"auditor"} and "temp" not in roles(boss)


def test_switched_off_role_is_not_offered_for_new_people(boss):
    boss.post("/api/v1/roles/", {"name": "Spare", "permissions": []})
    spare = roles(boss)["spare"]
    boss.post("/api/v1/roles/spare", {**spare, "active": False})
    keys = [r["key"] for r in boss.get("/api/v1/people/options").json()["roles"]]
    assert "spare" not in keys and "super" in keys


# ---------- Super admin rules in People ----------


def test_only_a_super_admin_gives_the_super_admin_role(signed_in, boss, masters_data):  # noqa: F811
    admin = signed_in("suresh", "admin")
    assert "super" not in [r["key"] for r in admin.get("/api/v1/people/options").json()["roles"]]
    r = admin.post("/api/v1/people/", member_form(role="super"))
    assert r.status_code == 400 and "Only a Super admin" in r.json()["error"]
    mail.outbox.clear()
    r = boss.post("/api/v1/people/", member_form(role="super"))
    assert r.status_code == 200, r.content
    assert any("was given the Super admin role" in m.subject for m in mail.outbox)


def test_a_vault_admin_cannot_change_or_remove_a_super_admin(signed_in, boss, masters_data):  # noqa: F811
    admin = signed_in("suresh", "admin")
    r = admin.post("/api/v1/people/akila", member_form(full_name="Akila", email="akila@example.com", role="member"))
    assert r.status_code == 403
    r = admin.post("/api/v1/people/akila/deactivate", {"reason": "Testing"})
    assert r.status_code == 403
    assert User.objects.get(username="akila").role == "super"


def test_super_admin_can_move_a_vault_admin_and_is_never_a_recovery_holder(boss, make_active_user, masters_data):  # noqa: F811,E501
    ids = [make_active_user(n, "mgmt")[0].id for n in ("d1", "d2", "d3")]
    r = boss.post("/api/v1/settings/", {"changes": {"recovery.holders": ids}})
    assert r.status_code == 200, r.content
    form = member_form(full_name="D1", email="d1@example.com", role="super")
    r = boss.post("/api/v1/people/d1", form)
    assert r.status_code == 400 and "recovery key holder" in r.json()["error"]
    akila = User.objects.get(username="akila")
    r = boss.post("/api/v1/settings/", {"changes": {"recovery.holders": [akila.id, ids[1], ids[2]]}})
    assert r.status_code == 400 and "Super admin can't be a recovery key holder" in r.json()["error"]


# ---------- Super admin alerts ----------


def test_only_a_super_admin_sets_the_alert_addresses(signed_in, boss):
    admin = signed_in("suresh", "admin")
    r = admin.post("/api/v1/settings/", {"changes": {"alerts.super_admin_emails": []}})
    assert r.status_code == 403
    r = boss.post("/api/v1/settings/", {"changes": {"alerts.super_admin_emails": ["not-an-email"]}})
    assert r.status_code == 400 and "not valid" in r.json()["error"]
    r = boss.post("/api/v1/settings/", {"changes": {"alerts.super_admin_emails": ["Director@Example.com"]}})
    assert r.status_code == 200 and r.json()["values"]["alerts.super_admin_emails"] == ["director@example.com"]


def test_access_rule_changes_and_removals_reach_the_second_person(signed_in, boss):
    boss.post("/api/v1/settings/", {"changes": {"alerts.super_admin_emails": ["director@example.com"]}})
    admin = signed_in("suresh", "admin")
    mail.outbox.clear()
    r = admin.post("/api/v1/settings/", {"changes": {"access.hours.start": "09:00"}})
    assert r.status_code == 200, r.content
    assert any("director@example.com" in m.to for m in mail.outbox)
    mail.outbox.clear()
    boss.post("/api/v1/settings/", {"changes": {"alerts.super_admin_emails": []}})
    assert any(m.to == ["director@example.com"] and "removed" in m.subject for m in mail.outbox)


def test_me_lists_every_action_for_a_super_admin_and_only_ticks_for_others(boss, signed_in):
    me = boss.get("/api/v1/auth/me").json()
    assert me["super"] and "roles.manage" in me["can"] and me["role_label"] == "Super admin"
    arun = signed_in("arun", "member").get("/api/v1/auth/me").json()
    assert arun["can"] == ["access.request", "assets.view", "github.request", "secrets.reveal_own"]
