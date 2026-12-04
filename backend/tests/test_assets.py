"""Slice 3: assets per client, logins with sealed item keys, reveal, sharing and withdrawing copies.

The browser's crypto is played with random bytes: the server never opens them, it only checks shapes and
that every person who must hold a copy gets one.
"""

import base64
import os
import uuid

import pytest
from django.core import mail
from django.core.management import call_command

from assets.models import Asset, KeyGrant, Login, LoginSecret
from audit.models import AuditEvent
from masters.models import Category, Client, Committee, CommitteeMember
from vaultsettings import store

from .conftest import fresh_code

pytestmark = pytest.mark.django_db


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


@pytest.fixture
def world(signed_in):
    call_command("seed_defaults")
    acme = Client.objects.create(code="C1", code_key="c1", name="Acme Jewellers", name_key="acme jewellers")
    other = Client.objects.create(code="C2", code_key="c2", name="Other Gold", name_key="other gold")
    sa = signed_in("boss", "super")
    cust = signed_in("ravi", "custodian")
    cust.user.scope_clients.add(acme)
    cust.user.scope_all_categories = True
    cust.user.save()
    com = Committee.objects.create(name="Client portals committee")
    CommitteeMember.objects.create(committee=com, user=cust.user)
    Category.objects.filter(key="portal").update(default_committee=com)
    return {"sa": sa, "cust": cust, "acme": acme, "other": other, "committee": com}


def secret_for(people, version=1, fields=("pw",)):
    return {
        "key_version": version,
        "fields": {f: {"nonce": b64(os.urandom(24)), "ct": b64(os.urandom(40))} for f in fields},
        "grants": [{"username": p.username, "sealed_key": b64(os.urandom(80))} for p in people],
    }


def portal(for_client, people, **over):
    body = {
        "category": "portal", "owner": "client", "client": for_client.pk, "name": "Admin portal",
        "values": {"details": {"url": "https://admin.acme.test", "ver": "4.2", "amc": "2027-03-31"}},
        "logins": [{"uid": str(uuid.uuid4()), "values": {"role": "Super Admin", "user": "root"}, "privileged": True,
                    "secret": secret_for(people)}],
    }
    body.update(over)
    return body


def test_custodian_adds_an_asset_and_every_holder_gets_a_sealed_copy(world):
    sa, cust = world["sa"], world["cust"]
    r = cust.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    assert r.status_code == 200, r.content
    a = Asset.objects.get()
    lg = Login.objects.get()
    assert (a.committee, a.next_expiry.isoformat(), lg.label, lg.privileged) == (world["committee"], "2027-03-31",
                                                                                 "Super Admin", True)
    assert set(KeyGrant.objects.values_list("user__username", "reason")) == {("boss", "super_admin"),
                                                                              ("ravi", "custodian")}
    assert LoginSecret.objects.filter(login=lg, field_key="pw").exists()
    ev = AuditEvent.objects.get(action="Asset created")
    assert "Admin portal" in ev.detail and "root" not in ev.detail
    body = r.json()
    assert body["login_list"][0]["secret_fields"] == ["pw"]
    assert "'ct'" not in str(body) and "sealed_key" not in str(body)  # no encrypted data outside a reveal


def test_a_save_that_leaves_out_a_super_admin_is_refused(world):
    r = world["cust"].post("/api/v1/assets/", portal(world["acme"], [world["cust"].user]))
    assert r.status_code == 409 and Asset.objects.count() == 0


def test_a_plain_text_secret_is_refused(world):
    body = portal(world["acme"], [world["sa"].user, world["cust"].user])
    body["logins"][0]["values"]["pw"] = "hunter2"
    r = world["cust"].post("/api/v1/assets/", body)
    assert r.status_code == 400 and "encrypted in the browser" in r.json()["error"]


@pytest.mark.parametrize("change, message", [
    ({"values": {"details": {"url": "not a url"}}}, "full address"),
    ({"values": {"details": {"ver": "1"}}}, 'fill in "Admin URL"'),
    ({"name": "  "}, "Give the asset a name"),
    ({"owner": "logimax", "client": None}, "can't be owned by Logimax"),
])
def test_values_are_checked_against_the_template(world, change, message):
    r = world["sa"].post("/api/v1/assets/", portal(world["acme"], [world["sa"].user, world["cust"].user], **change))
    assert r.status_code == 400 and message in r.json()["error"], r.content


def test_scope_limits_adding_listing_and_opening(world):
    sa, cust = world["sa"], world["cust"]
    r = cust.post("/api/v1/assets/", portal(world["other"], [sa.user, cust.user]))
    assert r.status_code == 403
    sa.post("/api/v1/assets/", portal(world["other"], [sa.user, cust.user], name="Other portal"))
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    other_id = Asset.objects.get(name="Other portal").pk
    assert [a["name"] for a in cust.get("/api/v1/assets/").json()["assets"]] == ["Admin portal"]
    assert cust.get(f"/api/v1/assets/{other_id}").status_code == 404
    assert len(sa.get("/api/v1/assets/").json()["assets"]) == 2
    menu = cust.get("/api/v1/assets/menu").json()
    assert menu["total"] == 1 and {"key": "portal", "label": "Client portals", "count": 1} in menu["categories"]


def test_a_user_role_sees_only_assets_given_to_them(world, signed_in):
    sa = world["sa"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, world["cust"].user]))
    m = signed_in("meena", "member")
    m.user.scope_all_clients = m.user.scope_all_categories = True
    m.user.save()
    assert m.get("/api/v1/assets/").json()["assets"] == []


def test_editing_keeps_secrets_unless_retyped_and_a_new_password_needs_a_new_key(world):
    sa, cust = world["sa"], world["cust"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    a = Asset.objects.get()
    lg = Login.objects.get()
    edit = {"name": "Admin portal (live)", "values": {"details": {"url": "https://live.acme.test"}},
            "logins": [{"id": lg.id, "uid": str(lg.uid), "values": {"role": "Super Admin", "user": "root"},
                        "privileged": True, "secret": None}]}
    assert cust.post(f"/api/v1/assets/{a.pk}", edit).status_code == 200
    assert LoginSecret.objects.filter(login=lg, key_version=1).exists()
    edit["logins"][0]["secret"] = secret_for([sa.user, cust.user], version=1)
    assert cust.post(f"/api/v1/assets/{a.pk}", edit).status_code == 409  # must be the next version
    edit["logins"][0]["secret"] = secret_for([sa.user, cust.user], version=2)
    assert cust.post(f"/api/v1/assets/{a.pk}", edit).status_code == 200
    lg.refresh_from_db()
    assert lg.key_version == 2
    assert KeyGrant.objects.filter(status="active", key_version=2).count() == 2
    assert set(KeyGrant.objects.filter(key_version=1).values_list("status", "sealed_key")) == {("ended", b"")}
    assert "new password" in AuditEvent.objects.filter(action="Asset changed").order_by("id").last().detail


def test_removing_a_login_wipes_its_secrets_and_copies(world):
    sa, cust = world["sa"], world["cust"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    a = Asset.objects.get()
    r = cust.post(f"/api/v1/assets/{a.pk}", {"name": a.name, "values": a.values, "logins": []})
    assert r.status_code == 200
    assert LoginSecret.objects.count() == 0 and not KeyGrant.objects.filter(status="active").exists()
    assert Login.objects.get().active is False


def test_archive_needs_a_reason_and_blocks_edits(world):
    sa = world["sa"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, world["cust"].user]))
    a = Asset.objects.get()
    assert sa.post(f"/api/v1/assets/{a.pk}/archive", {"reason": ""}).status_code == 400
    assert sa.post(f"/api/v1/assets/{a.pk}/archive", {"reason": "Client left"}).status_code == 200
    assert sa.post(f"/api/v1/assets/{a.pk}", {"name": "x"}).status_code == 400
    assert sa.get("/api/v1/assets/").json()["assets"] == []
    assert len(sa.get("/api/v1/assets/?archived=1").json()["assets"]) == 1


def test_super_admin_reveal_needs_fresh_2fa_and_a_reason_and_alerts_the_second_person(world):
    sa, cust = world["sa"], world["cust"]
    store.save({"alerts.super_admin_emails": ["watcher@example.com"]}, by=sa.user)
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    lg = Login.objects.get()
    url = f"/api/v1/assets/logins/{lg.pk}/reveal"
    assert sa.post(url, {"code": fresh_code(sa.user, sa.secret), "reason": "hi"}).status_code == 400
    assert sa.post(url, {"code": "000000", "reason": "Reset a client user"}).status_code == 400
    mail.outbox.clear()
    r = sa.post(url, {"code": fresh_code(sa.user, sa.secret), "reason": "Reset a client user"})
    assert r.status_code == 200, r.content
    body = r.json()
    grant = KeyGrant.objects.get(user=sa.user, status="active")
    assert body["sealed_key"] == b64(bytes(grant.sealed_key)) and body["fields"][0]["key"] == "pw"
    assert AuditEvent.objects.filter(action="Revealed (Super admin)", detail__contains="Reset a client user").exists()
    assert any("watcher@example.com" in m.to for m in mail.outbox)


def test_custodian_reveals_in_scope_and_others_cannot(world, signed_in):
    sa, cust = world["sa"], world["cust"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    lg = Login.objects.get()
    url = f"/api/v1/assets/logins/{lg.pk}/reveal"
    r = cust.post(url, {"code": fresh_code(cust.user, cust.secret), "reason": "Client asked for help"})
    assert r.status_code == 200
    iso = signed_in("isha", "iso")
    assert iso.post(url, {"code": "123456", "reason": "Just looking"}).status_code == 403


def test_losing_super_admin_or_a_committee_seat_withdraws_copies_and_a_new_super_admin_is_shared_with(
        world, signed_in):
    sa, cust = world["sa"], world["cust"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, cust.user]))
    second = signed_in("sita", "super")  # joins after the login was saved
    items = sa.get("/api/v1/assets/share").json()
    assert items["total"] == 1 and items["items"][0]["missing"][0]["username"] == "sita"
    lg = Login.objects.get()
    copy = {"login": lg.pk, "username": "sita", "key_version": 1, "sealed_key": b64(os.urandom(80))}
    r = sa.post("/api/v1/assets/share", {"code": fresh_code(sa.user, sa.secret), "copies": [copy]})
    assert r.status_code == 200 and r.json()["shared"] == 1
    assert KeyGrant.objects.filter(user=second.user, status="active").exists()

    from assets.services import sync_user

    second.user.role = "admin"
    second.user.save()
    assert sync_user(second.user) == 1
    assert KeyGrant.objects.get(user=second.user).sealed_key == b""
    CommitteeMember.objects.filter(user=cust.user).delete()
    assert sync_user(cust.user) == 1


def test_fields_in_use_can_only_be_switched_off(world):
    sa = world["sa"]
    sa.post("/api/v1/assets/", portal(world["acme"], [sa.user, world["cust"].user]))
    from masters.models import TemplateField
    from masters.usage import category_in_use, field_in_use

    assert field_in_use(TemplateField.objects.get(section__category__key="portal", key="url"))
    assert field_in_use(TemplateField.objects.get(section__category__key="portal", key="pw"))
    assert not field_in_use(TemplateField.objects.get(section__category__key="server", key="host"))
    assert category_in_use(Category.objects.get(key="portal"))


def test_approval_steps_is_1_or_2(world):
    sa = world["sa"]
    c = sa.get("/api/v1/masters/categories/dlt").json()
    assert c["approval_steps"] == 1
    c["approval_steps"] = 3
    assert sa.post("/api/v1/masters/categories/dlt", c).status_code == 400
    c["approval_steps"] = 2
    assert sa.post("/api/v1/masters/categories/dlt", c).status_code == 200, sa.post(
        "/api/v1/masters/categories/dlt", c).content
    assert Category.objects.get(key="dlt").approval_steps == 2


def test_daily_super_admin_reveal_summary(world):
    store.save({"alerts.super_admin_emails": ["watcher@example.com"]}, by=world["sa"].user)
    mail.outbox.clear()
    call_command("super_reveal_summary")
    assert any("watcher@example.com" in m.to and "summary" in m.subject for m in mail.outbox)
