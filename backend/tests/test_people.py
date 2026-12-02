"""Slice 2: Vault users, created and managed by the Vault admin (Design section 8; prototype: People)."""

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from accounts.models import Invite, User
from audit.models import AuditEvent
from masters.models import Category, Client, Committee, CommitteeMember, Team

from .conftest import Browser
from .test_signin import sign_in

pytestmark = pytest.mark.django_db


@pytest.fixture
def masters_data(db):
    support = Team.objects.create(name="Support team")
    c1 = Committee.objects.create(name="Client portals committee")
    client = Client.objects.create(code="LMX-C001", code_key="lmx-c001", name="Aurum Jewellers",
                                   name_key="aurum jewellers")
    cat = Category.objects.create(key="portal", name="Client admin portal")
    return {"team": support, "committee": c1, "client": client, "category": cat}


def member_form(**over):
    form = {
        "full_name": "Anand K",
        "username": "anand.k",
        "email": "anand@example.com",
        "title": "Support",
        "role": "member",
        "teams": [],
        "scope": {"logimax": False, "all_clients": True, "all_categories": True},
    }
    form.update(over)
    return form


def test_admin_creates_member_with_team_and_scope_and_invite_is_emailed(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    mail.outbox.clear()
    form = member_form(teams=[masters_data["team"].id],
                       scope={"logimax": True, "clients": [masters_data["client"].id],
                              "categories": [masters_data["category"].id]})
    r = admin.post("/api/v1/people/", form)
    assert r.status_code == 200, r.content
    body = r.json()
    assert body["status"] == "invited" and body["teams"] == [masters_data["team"].id]
    assert body["scope_text"] == "Aurum Jewellers + Logimax assets · Client admin portal"
    u = User.objects.get(username="anand.k")
    assert u.created_by.username == "suresh" and not u.has_usable_password()
    assert Invite.objects.filter(user=u, used_at__isnull=True).count() == 1
    assert len(mail.outbox) == 1 and "/invite#" in mail.outbox[0].body and mail.outbox[0].to == ["anand@example.com"]
    assert AuditEvent.objects.filter(action="User created", target="anand.k").exists()


@pytest.mark.parametrize("over,message", [
    ({"username": "Anand K"}, "Username: 3 to 30"),
    ({"username": "suresh"}, "already taken"),
    ({"email": "not-an-email"}, "valid company email"),
    ({"role": "god"}, "Choose a role"),
    ({"role": "custodian"}, "at least one committee"),
    ({"scope": {"logimax": False, "all_clients": False, "all_categories": True}}, "Scope: tick Logimax"),
    ({"scope": {"logimax": True, "all_clients": False, "all_categories": False}}, "Scope: tick All categories"),
    ({"account_ends_on": "2020-01-01"}, "after today"),
    ({"github_username": "bad name!"}, "GitHub username"),
])
def test_user_form_is_checked_on_the_server(signed_in, masters_data, over, message):
    admin = signed_in("suresh", "admin")
    r = admin.post("/api/v1/people/", member_form(**over))
    assert r.status_code == 400 and message in r.json()["error"]


def test_custodian_joins_committees_and_has_no_teams(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    form = member_form(username="ravi", email="ravi@example.com", role="custodian",
                       committees=[masters_data["committee"].id], teams=[masters_data["team"].id])
    assert admin.post("/api/v1/people/", form).status_code == 200
    ravi = User.objects.get(username="ravi")
    assert CommitteeMember.objects.filter(user=ravi, committee=masters_data["committee"]).exists()
    assert not ravi.teams.exists()


def test_iso_has_a_scope_but_no_github(signed_in, masters_data):
    # CR-1: scope applies to every role except Super admin; GitHub only to roles that request or approve it.
    admin = signed_in("suresh", "admin")
    form = member_form(username="lakshmi", email="lakshmi@example.com", role="iso", github_username="x")
    body = admin.post("/api/v1/people/", form).json()
    assert body["scope_text"] and body["github_username"] == ""


def test_role_change_signs_the_person_out_everywhere(signed_in, make_active_user, masters_data):
    admin = signed_in("suresh", "admin")
    arun = signed_in("arun", "member")
    assert arun.get("/api/v1/auth/me").status_code == 200
    form = member_form(full_name="Arun", email="arun@example.com", role="mgmt")
    form.pop("username")
    r = admin.post("/api/v1/people/arun", form)
    assert r.status_code == 200, r.content
    assert r.json()["role"] == "mgmt"
    assert arun.get("/api/v1/auth/me").status_code == 401
    assert AuditEvent.objects.filter(action="Role changed", target="arun").exists()


def test_detail_change_does_not_sign_out(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    arun = signed_in("arun", "member")
    form = member_form(full_name="Arun Kumar", email="arun@example.com")
    assert admin.post("/api/v1/people/arun", form).status_code == 200
    assert arun.get("/api/v1/auth/me").status_code == 200
    assert AuditEvent.objects.filter(action="User changed", target="arun", detail__contains="name").exists()


def test_admin_cannot_change_own_role_or_mark_self_inactive(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    form = member_form(full_name="Suresh", email="suresh@example.com", role="member")
    assert "own role" in admin.post("/api/v1/people/suresh", form).json()["error"]
    r = admin.post("/api/v1/people/suresh/deactivate", {"reason": "Testing"})
    assert r.status_code == 400 and "yourself" in r.json()["error"]


def test_mark_inactive_ends_access_at_once(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    arun = signed_in("arun", "member")
    r = admin.post("/api/v1/people/arun/deactivate", {"reason": "Left the company"})
    assert r.status_code == 200 and r.json()["status"] == "inactive"
    assert arun.get("/api/v1/auth/me").status_code == 401
    b = Browser()
    assert b.post("/api/v1/auth/login", {"username": "arun", "auth_key": arun.auth_key}).status_code == 400
    assert AuditEvent.objects.filter(action="Marked inactive", target="arun", detail="Left the company").exists()


def test_leaver_leaves_committees_and_the_admin_is_warned(signed_in, make_active_user, masters_data):
    admin = signed_in("suresh", "admin")
    c = masters_data["committee"]
    for name in ("ravi", "priya"):
        u, _, _ = make_active_user(name, "custodian")
        CommitteeMember.objects.create(committee=c, user=u)
    r = admin.post("/api/v1/people/ravi/deactivate", {"reason": "Left"})
    assert r.status_code == 200
    assert r.json()["warnings"] == ["Client portals committee now has 1 member. Add a custodian."]
    assert c.members.count() == 1


def test_committee_needs_two_members_when_a_role_changes(signed_in, make_active_user, masters_data):
    admin = signed_in("suresh", "admin")
    c = masters_data["committee"]
    for name in ("ravi", "priya"):
        u, _, _ = make_active_user(name, "custodian")
        CommitteeMember.objects.create(committee=c, user=u)
    form = member_form(full_name="Ravi", email="ravi@example.com", role="member")
    r = admin.post("/api/v1/people/ravi", form)
    assert r.status_code == 400 and "at least 2 members" in r.json()["error"]
    assert User.objects.get(username="ravi").role == "custodian"  # nothing half-saved


def test_resend_invite_replaces_the_old_link(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    admin.post("/api/v1/people/", member_form())
    first = Invite.objects.get(user__username="anand.k")
    assert admin.post("/api/v1/people/anand.k/invite").status_code == 200
    first.refresh_from_db()
    assert not first.is_usable()
    assert Invite.objects.filter(user__username="anand.k", used_at__isnull=True,
                                 expires_at__gt=timezone.now()).count() == 1


def test_unlock(signed_in, masters_data):
    admin = signed_in("suresh", "admin")
    arun = signed_in("arun", "member")
    User.objects.filter(pk=arun.user.pk).update(admin_locked=True)
    assert admin.post("/api/v1/people/arun/unlock").status_code == 200
    assert not User.objects.get(pk=arun.user.pk).is_locked()
    assert admin.post("/api/v1/people/arun/unlock").status_code == 400


def test_account_end_date_stops_sign_in(make_active_user):
    user, auth_key, secret = make_active_user("temp")
    User.objects.filter(pk=user.pk).update(account_ends_on=timezone.localdate() - timedelta(days=1))
    b = Browser()
    assert b.post("/api/v1/auth/login", {"username": "temp", "auth_key": auth_key}).status_code == 400


@pytest.mark.parametrize("role,list_status,create_status", [
    ("member", 403, 403), ("mgmt", 403, 403), ("custodian", 200, 403), ("iso", 200, 403), ("admin", 200, 400),
])
def test_people_api_by_role(signed_in, role, list_status, create_status):
    b = signed_in(f"p{role}", role)
    assert b.get("/api/v1/people/").status_code == list_status
    assert b.post("/api/v1/people/", {}).status_code == create_status


def test_sign_in_helper_still_works(make_active_user):
    user, auth_key, secret = make_active_user("plain")
    assert sign_in(Browser(), "plain", auth_key, secret, offset=1).status_code == 200
