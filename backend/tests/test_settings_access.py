"""Slice 2: Settings — office-IP and working-hours rules, emergency access, Vault password rotation (sections 7, 9)."""

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from accounts.models import PasswordHistory, User
from audit.models import AuditEvent
from vaultsettings.models import AllowedNetwork, EmergencyAccess, Setting

from .conftest import Browser, b64, fresh_code, now_code

pytestmark = pytest.mark.django_db
OUTSIDE = "198.51.100.7"


@pytest.fixture
def admin(signed_in):
    return signed_in("suresh", "admin")


@pytest.fixture
def boss(signed_in):
    """A Super admin: the only role with "Recovery key holders" by default (CR-1)."""
    return signed_in("akila", "super")


def save(b, **changes):
    return b.post("/api/v1/settings/", {"changes": changes})


# ---------- settings ----------


def test_settings_are_admin_only(signed_in):
    for role in ("member", "custodian", "iso", "mgmt"):
        assert signed_in(f"s{role}", role).get("/api/v1/settings/").status_code == 403


def test_change_is_audited_and_a_looser_one_alerts_iso(admin, make_active_user):
    make_active_user("lakshmi", "iso")
    mail.outbox.clear()
    assert save(admin, **{"password.rotation_days": 60}).status_code == 200
    assert mail.outbox == []  # stricter: no alert
    assert AuditEvent.objects.filter(action="Setting changed", detail="Change every (days, 0 = off): 90 → 60").exists()
    assert save(admin, **{"session.idle_minutes": 30}).status_code == 200
    assert len(mail.outbox) == 1 and "lakshmi@example.com" in mail.outbox[0].to
    assert "Sign out after idle (minutes): 15 → 30" in mail.outbox[0].body


@pytest.mark.parametrize("changes,message", [
    ({"password.min_length": 8}, "between 12 and 64"),
    ({"session.idle_minutes": "15"}, "whole number"),
    ({"access.hours.start": "21:00"}, "closing time must be after"),
    ({"access.hours.days": []}, "pick at least one day"),
    ({"recovery.holders": [1, 1, 1]}, "3 different people"),
    ({"no.such": 1}, "not a setting"),
])
def test_values_are_checked(boss, changes, message):
    r = save(boss, **changes)
    assert r.status_code == 400 and message in r.json()["error"]


def test_recovery_holders_must_be_active_users(boss, make_active_user):
    ids = [make_active_user(n)[0].id for n in ("h1", "h2")]
    assert "3 different active" in save(boss, **{"recovery.holders": [*ids, 999999]}).json()["error"]
    ids.append(make_active_user("h3")[0].id)
    assert save(boss, **{"recovery.holders": ids}).status_code == 200


def test_idle_minutes_setting_is_used_by_the_session(admin):
    save(admin, **{"session.idle_minutes": 5})
    assert admin.get("/api/v1/auth/me").json()["idle_minutes"] == 5


def test_lockout_setting_is_used(make_active_user):
    Setting.objects.create(key="lockout.failures", value=3)
    user, _, _ = make_active_user("lock3")
    b = Browser()
    for _ in range(3):
        b.post("/api/v1/auth/login", {"username": "lock3", "auth_key": b64(b"w" * 32)})
    user.refresh_from_db()
    assert user.is_locked()


# ---------- office-IP rule ----------


def test_office_ip_rule_needs_an_address_and_must_not_lock_out_the_admin(admin):
    r = save(admin, **{"access.office_ip.enabled": True})
    assert "Add the office IP" in r.json()["error"]
    admin.post("/api/v1/settings/networks", {"cidr": "203.0.113.10", "label": "Office static IP"})
    r = save(admin, **{"access.office_ip.enabled": True})
    assert "lock you out" in r.json()["error"]
    admin.post("/api/v1/settings/networks", {"cidr": "127.0.0.1", "label": "This laptop"})
    assert save(admin, **{"access.office_ip.enabled": True}).status_code == 200


@pytest.mark.parametrize("cidr,message", [("0.0.0.0/0", "too wide"), ("10.0.0.0/8", "too wide"),
                                          ("not-an-ip", "Enter an IP")])
def test_network_list_refuses_wide_or_bad_ranges(admin, cidr, message):
    r = admin.post("/api/v1/settings/networks", {"cidr": cidr, "label": "x"})
    assert r.status_code == 400 and message in r.json()["error"]


def test_adding_an_address_alerts_iso(admin, make_active_user):
    make_active_user("lakshmi", "iso")
    mail.outbox.clear()
    r = admin.post("/api/v1/settings/networks", {"cidr": "203.0.113.0/29", "label": "Office"})
    assert r.status_code == 200 and r.json()["networks"][0]["cidr"] == "203.0.113.0/29"
    assert len(mail.outbox) == 1 and "office-IP list" in mail.outbox[0].subject


def office_rule_on():
    AllowedNetwork.objects.create(cidr="127.0.0.1", label="Office")
    Setting.objects.update_or_create(key="access.office_ip.enabled", defaults={"value": True})


def test_outside_the_office_sign_in_is_refused_before_the_password(make_active_user):
    _, auth_key, _ = make_active_user("arun")
    office_rule_on()
    b = Browser(OUTSIDE)
    r = b.post("/api/v1/auth/prelogin", {"username": "arun"})
    assert r.status_code == 403 and r.json()["reason"] == "network"
    r = b.post("/api/v1/auth/login", {"username": "arun", "auth_key": auth_key})
    assert r.status_code == 403
    ev = AuditEvent.objects.filter(action="Access refused").first()
    assert ev.ip == OUTSIDE and "Outside the office network" in ev.detail
    assert Browser().post("/api/v1/auth/prelogin", {"username": "arun"}).status_code == 200


def test_a_signed_in_session_from_outside_ends(signed_in):
    b = signed_in("arun", "member")
    office_rule_on()
    b.c.defaults["REMOTE_ADDR"] = OUTSIDE
    r = b.get("/api/v1/auth/me")
    assert r.status_code == 403 and r.json()["reason"] == "network"
    b.c.defaults["REMOTE_ADDR"] = "127.0.0.1"
    assert b.get("/api/v1/auth/me").status_code == 401  # the session was ended


def test_access_status_is_public(db):
    office_rule_on()
    assert Browser(OUTSIDE).get("/api/v1/auth/access").json()["inside"] is False
    assert Browser().get("/api/v1/auth/access").json()["inside"] is True


# ---------- working-hours rule ----------


def closed_today():
    today = timezone.localdate().weekday()
    Setting.objects.create(key="access.hours.days", value=[(today + 1) % 7])
    Setting.objects.create(key="access.hours.enabled", value=True)


def test_outside_working_hours_is_refused(signed_in):
    b = signed_in("arun", "member")
    closed_today()
    r = b.get("/api/v1/auth/me")
    assert r.status_code == 403 and r.json()["reason"] == "hours" and "closed now" in r.json()["error"]


def test_admin_cannot_switch_hours_on_while_closed(admin):
    today = timezone.localdate().weekday()
    r = save(admin, **{"access.hours.days": [(today + 1) % 7], "access.hours.enabled": True})
    assert r.status_code == 400 and "sign everyone out" in r.json()["error"]


def test_closing_time_job_ends_sessions(signed_in):
    from django.contrib.sessions.models import Session
    from django.core.management import call_command

    signed_in("arun", "member")
    assert Session.objects.count() >= 1
    closed_today()
    call_command("end_closed_sessions")
    assert not [s for s in Session.objects.all() if s.get_decoded().get("_auth_user_id")]


# ---------- emergency access ----------


def test_emergency_access_lets_one_person_in_and_alerts_every_use(admin, make_active_user):
    make_active_user("lakshmi", "iso")
    arun, auth_key, secret = make_active_user("arun")
    office_rule_on()
    mail.outbox.clear()
    r = admin.post("/api/v1/settings/emergency", {"username": "arun", "lift_network": True, "hours": 4,
                                                   "reason": "Server down at night"})
    assert r.status_code == 200, r.content
    assert len(mail.outbox) == 1 and "Emergency access given" in mail.outbox[0].subject
    b = Browser(OUTSIDE)
    assert b.post("/api/v1/auth/prelogin", {"username": "arun"}).status_code == 200
    assert b.post("/api/v1/auth/login", {"username": "arun", "auth_key": auth_key}).status_code == 200
    assert b.post("/api/v1/auth/code", {"code": now_code(secret, 1)}).status_code == 200
    assert len(mail.outbox) == 2 and "signed in with emergency access" in mail.outbox[1].subject
    g = EmergencyAccess.objects.get(user=arun)
    assert g.use_count == 1
    assert AuditEvent.objects.filter(action="Signed in with emergency access", target="arun").exists()
    # Someone else from outside is still refused.
    assert Browser(OUTSIDE).post("/api/v1/auth/prelogin", {"username": "suresh"}).status_code == 403
    # Ending it early ends the outside session too.
    admin.post(f"/api/v1/settings/emergency/{g.id}/end")
    assert b.get("/api/v1/auth/me").status_code == 403


def test_emergency_access_only_lifts_what_it_says(make_active_user, admin):
    _, auth_key, _ = make_active_user("arun")
    office_rule_on()
    admin.post("/api/v1/settings/emergency", {"username": "arun", "lift_hours": True, "hours": 2,
                                              "reason": "Late patching"})
    assert Browser(OUTSIDE).post("/api/v1/auth/prelogin", {"username": "arun"}).status_code == 403


def test_emergency_access_ends_by_itself(make_active_user, admin):
    arun, _, _ = make_active_user("arun")
    office_rule_on()
    admin.post("/api/v1/settings/emergency", {"username": "arun", "lift_network": True, "hours": 1,
                                              "reason": "Short job"})
    EmergencyAccess.objects.filter(user=arun).update(ends_at=timezone.now() - timedelta(seconds=1))
    assert Browser(OUTSIDE).post("/api/v1/auth/prelogin", {"username": "arun"}).status_code == 403


@pytest.mark.parametrize("data,message", [
    ({"username": "suresh", "lift_network": True, "hours": 2, "reason": "Myself please"}, "Another Vault admin"),
    ({"username": "arun", "hours": 2, "reason": "Nothing to lift"}, "Choose what to lift"),
    ({"username": "arun", "lift_network": True, "hours": 25, "reason": "Too long time"}, "1 to 24 hours"),
    ({"username": "arun", "lift_network": True, "hours": 2, "reason": ""}, "Give a reason"),
])
def test_emergency_access_rules(admin, make_active_user, data, message):
    make_active_user("arun")
    r = admin.post("/api/v1/settings/emergency", data)
    assert r.status_code == 400 and message in r.json()["error"]


# ---------- Vault password rotation (section 9A) ----------


def change(b, current: str, new: str, code: str):
    return b.post("/api/v1/auth/password", {"current_auth_key": current, "new_auth_key": new,
                                            "enc_private_key": b64(b"k" * 48), "nonce": b64(b"n" * 24),
                                            "code": code})


def test_change_password_keeps_this_session_and_ends_others(signed_in):
    b = signed_in("arun", "member")
    other = Browser()
    other.post("/api/v1/auth/login", {"username": "arun", "auth_key": b.auth_key})
    other.post("/api/v1/auth/code", {"code": fresh_code(b.user, b.secret)})
    assert other.get("/api/v1/auth/me").status_code == 200
    new = b64(b"N" * 32)
    r = change(b, b.auth_key, new, fresh_code(b.user, b.secret))
    assert r.status_code == 200, r.content
    assert b.get("/api/v1/auth/me").status_code == 200
    assert other.get("/api/v1/auth/me").status_code == 401
    assert PasswordHistory.objects.filter(user=b.user).count() == 1
    u = User.objects.get(pk=b.user.pk)
    assert u.check_password(new) and bytes(u.enc_private_key) == b"k" * 48


def test_reuse_and_wrong_current_password(signed_in):
    b = signed_in("arun", "member")
    first = b.auth_key
    assert "not the one you use now" in change(b, first, first, fresh_code(b.user, b.secret)).json()["error"]
    second = b64(b"2" * 32)
    assert change(b, first, second, fresh_code(b.user, b.secret)).status_code == 200
    r = change(b, second, first, fresh_code(b.user, b.secret))
    assert r.status_code == 400 and "used this password before" in r.json()["error"]
    r = change(b, b64(b"x" * 32), b64(b"3" * 32), fresh_code(b.user, b.secret))
    assert r.status_code == 400 and "current Vault password" in r.json()["error"]
    assert User.objects.get(pk=b.user.pk).failed_count == 1


def test_expired_password_must_be_changed_first(signed_in):
    b = signed_in("suresh", "admin")
    User.objects.filter(pk=b.user.pk).update(password_changed_at=timezone.now() - timedelta(days=91))
    me = b.get("/api/v1/auth/me").json()
    assert me["password"]["change_required"] is True
    r = b.get("/api/v1/people/")
    assert r.status_code == 403 and r.json()["reason"] == "password_expired"
    assert change(b, b.auth_key, b64(b"N" * 32), fresh_code(b.user, b.secret)).status_code == 200
    assert b.get("/api/v1/people/").status_code == 200


def test_rotation_reminder_and_off_switch(signed_in):
    b = signed_in("arun", "member")
    User.objects.filter(pk=b.user.pk).update(password_changed_at=timezone.now() - timedelta(days=80))
    p = b.get("/api/v1/auth/me").json()["password"]
    assert p["remind"] is True and p["days_left"] == 10
    Setting.objects.create(key="password.rotation_days", value=0)
    p = b.get("/api/v1/auth/me").json()["password"]
    assert p["expires_on"] is None and p["remind"] is False


# ---------- reminder rules ----------


def test_reminder_rules(admin):
    r = admin.post("/api/v1/settings/reminders", {"name": "Default", "days": [7, 30, 1], "to_owner": True,
                                                  "via_email": True})
    rule = r.json()["reminder_rules"][0]
    assert rule["days"] == [30, 7, 1] and rule["is_default"] is True
    assert "can't be removed" in admin.post(f"/api/v1/settings/reminders/{rule['id']}/remove").json()["error"]
    r = admin.post("/api/v1/settings/reminders", {"name": "SSL", "days": [60], "via_email": True})
    assert "at least one person" in r.json()["error"]
