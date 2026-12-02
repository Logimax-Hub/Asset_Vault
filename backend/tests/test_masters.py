"""Slice 2: masters — client import, categories and templates, committees, teams, option lists."""

import io

import pytest
from django.core.management import call_command
from django.test.client import encode_multipart

from audit.models import AuditEvent
from masters.models import Category, Client, ClientImport, Committee, OptionList, Team, TemplateField

pytestmark = pytest.mark.django_db

SAMPLE = "\r\n".join([
    "client_code,client_name,status",
    "LMX-C001,Aurum Jewellers,Active",
    "LMX-C002,Kanak Gold Pvt Ltd,Active",
    "LMX-C003,Navratna Retail,Inactive",
    "LMX-C005,Sri Lakshmi Jewellery,Active",
    'LMX-C006,"Thangam Gold House, Madurai",Active',
    "LMX-C005,Sri Lakshmi Jewellery,Active",
    ",Ruby Jewels,Active",
    "LMX-C099,Aurum Jewellers,Active",
    "LMX-C007,=HYPERLINK(1),Active",
    "LMX-C008,Gold Mart,Maybe",
])


def upload(b, name: str, data: bytes):
    body = encode_multipart("BoUnDaRy", {"file": _named(name, data)})
    return b.c.post("/api/v1/masters/clients/import", body, content_type="multipart/form-data; boundary=BoUnDaRy",
                    HTTP_X_CSRFTOKEN=b._csrf())


def _named(name, data):
    f = io.BytesIO(data)
    f.name = name
    return f


@pytest.fixture
def admin(signed_in):
    return signed_in("suresh", "admin")


# ---------- client import ----------


def test_import_preview_saves_nothing_and_explains_every_row(admin):
    r = upload(admin, "pm-clients.csv", SAMPLE.encode())
    assert r.status_code == 200, r.content
    body = r.json()
    assert Client.objects.count() == 0
    by_line = {row["line"]: row for row in body["rows"]}
    assert by_line[2]["action"] == "new"
    assert by_line[6]["action"] == "new" and by_line[6]["name"] == "Thangam Gold House, Madurai"
    assert by_line[7]["reason"] == "Code repeated in this file (line 5)"
    assert by_line[8]["reason"] == "No client code"
    assert by_line[9]["reason"] == "Name repeated in this file (line 2)"
    assert by_line[10]["action"] == "new"  # formula-like text is kept as text
    assert by_line[11]["reason"] == "Status must be Active or Inactive"
    assert body["counts"] == {"new": 6, "update": 0, "same": 0, "skip": 4}


def test_confirm_saves_then_the_same_file_changes_nothing(admin):
    batch = upload(admin, "a.csv", SAMPLE.encode()).json()
    r = admin.post(f"/api/v1/masters/clients/import/{batch['id']}/confirm")
    assert r.status_code == 200 and r.json()["status"] == "done"
    assert Client.objects.count() == 6
    assert Client.objects.get(code="LMX-C003").status == "inactive"
    assert AuditEvent.objects.filter(action="Clients imported", detail__startswith="6 new").exists()
    again = upload(admin, "a.csv", SAMPLE.encode()).json()
    assert again["counts"] == {"new": 0, "update": 0, "same": 6, "skip": 4}
    assert admin.post(f"/api/v1/masters/clients/import/{batch['id']}/confirm").status_code == 409


def test_update_matches_on_code_ignoring_capitals_and_never_deletes(admin):
    upload_and_confirm(admin, "client_code,client_name,status\nLMX-C001,Aurum Jewellers,Active\nLMX-C002,Kanak,Active")
    batch = upload(admin, "b.csv", b"Client Code,Client Name,Status\nlmx-c001,Aurum Jewellers Ltd,Inactive\n").json()
    row = batch["rows"][0]
    assert row["action"] == "update"
    assert row["changes"] == ["Code: LMX-C001 → lmx-c001", "Name: Aurum Jewellers → Aurum Jewellers Ltd",
                              "Status: Active → Inactive"]
    assert batch["not_in_file"] == 1
    admin.post(f"/api/v1/masters/clients/import/{batch['id']}/confirm")
    assert Client.objects.count() == 2
    assert Client.objects.get(code_key="lmx-c001").name == "Aurum Jewellers Ltd"


def test_name_used_by_another_code_is_skipped(admin):
    upload_and_confirm(admin, "client_code,client_name\nLMX-C001,Aurum Jewellers")
    batch = upload(admin, "c.csv", b"client_code,client_name\nLMX-C099,aurum jewellers").json()
    assert batch["rows"][0]["reason"] == "Name already used by LMX-C001"


def test_xlsx_import(admin):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.append(["client_code", "client_name", "status"])
    ws.append(["LMX-C010", "Example Jewellers", "Active"])
    ws.append([1001, "Numeric Code Jewels", None])
    buf = io.BytesIO()
    wb.save(buf)
    batch = upload(admin, "clients.xlsx", buf.getvalue()).json()
    assert [r["code"] for r in batch["rows"]] == ["LMX-C010", "1001"]
    assert batch["counts"]["new"] == 2


@pytest.mark.parametrize("name,data,message", [
    ("big.csv", b"a" * (2 * 1024 * 1024 + 1), "over 2 MB"),
    ("clients.xls", b"x", "Use a .csv or .xlsx file"),
    ("bad.xlsx", b"not a zip", "could not be read"),
    ("empty.csv", b"\n\n", "empty"),
    ("nohead.csv", b"code_x,name_y\n1,2", "column names"),
])
def test_bad_files_are_refused(admin, name, data, message):
    r = upload(admin, name, data)
    assert r.status_code == 400 and message in r.json()["error"]


def test_export_escapes_formulas(admin):
    upload_and_confirm(admin, "client_code,client_name\nLMX-C007,=HYPERLINK(1)\n-C9,@Name")
    r = admin.get("/api/v1/masters/clients/export.csv")
    text = r.content.decode("utf-8-sig")
    assert "'=HYPERLINK(1)" in text and "'-C9,'@Name" in text


def test_only_the_uploader_confirms(admin, signed_in):
    batch = upload(admin, "a.csv", SAMPLE.encode()).json()
    other = signed_in("admin2", "admin")
    assert other.post(f"/api/v1/masters/clients/import/{batch['id']}/confirm").status_code == 403


def upload_and_confirm(b, text: str):
    batch = upload(b, "x.csv", text.encode()).json()
    assert b.post(f"/api/v1/masters/clients/import/{batch['id']}/confirm").status_code == 200


# ---------- categories and templates ----------


@pytest.fixture
def seeded(db):
    call_command("seed_defaults")


def test_seed_is_safe_to_run_twice(seeded):
    call_command("seed_defaults")
    assert Category.objects.count() == 6
    portal = Category.objects.get(key="portal")
    assert portal.default_logins.filter(team__name="Support team").exists()
    assert portal.screen["menu"] and portal.screen["label"] == "Client portals"


def template(admin, key="portal"):
    r = admin.get(f"/api/v1/masters/categories/{key}")
    assert r.status_code == 200
    return r.json()


def save(admin, t, key="portal"):
    return admin.post(f"/api/v1/masters/categories/{key}", t)


def test_template_round_trip_and_audit(admin, seeded):
    t = template(admin)
    t["sections"][0]["fields"].append({"label": "Go-live date", "type": "date", "track_expiry": True,
                                       "show_in_list": True})
    t["rotation_days"] = 45
    r = save(admin, t)
    assert r.status_code == 200, r.content
    f = TemplateField.objects.get(section__category__key="portal", label="Go-live date")
    assert f.key == "go_live_date" and f.track_expiry
    assert Category.objects.get(key="portal").rotation_days == 45
    ev = AuditEvent.objects.filter(action="Template changed", target="Client admin portal").first()
    assert "added Go-live date" in ev.detail and "rotation: None → 45" in ev.detail


def test_secret_fields_never_listed_or_searched(admin, seeded):
    t = template(admin)
    login = t["sections"][1]
    pw = next(f for f in login["fields"] if f["type"] == "secret")
    pw["searchable"] = pw["show_in_list"] = True
    assert save(admin, t).status_code == 200
    f = TemplateField.objects.get(pk=pw["id"])
    assert not f.searchable and not f.show_in_list


@pytest.mark.parametrize("change,message", [
    (lambda t: t["sections"][0]["fields"].append({"label": "Token", "type": "secret"}), "secret fields go in"),
    (lambda t: t["sections"][0].update(holds_logins=True), "Only one section can hold logins"),
    (lambda t: t["sections"][1]["fields"].insert(0, {"label": "Key", "type": "secret", "required": True}),
     "first field names each login"),
    (lambda t: t["sections"][0]["fields"].append({"label": "Plan", "type": "dropdown"}), "choose the option list"),
    (lambda t: t.update(exit_steps=[]), "Exit checklist"),
    (lambda t: t.update(sections=[]), "at least one section"),
    (lambda t: t["default_logins"].__setitem__(0, {"label": "Super Admin", "privileged": True,
                                                   "team": Team.objects.first().id}), "privileged"),
    (lambda t: t.update(rotation_days=999), "0 to 730"),
])
def test_template_rules(admin, seeded, change, message):
    t = template(admin)
    change(t)
    r = save(admin, t)
    assert r.status_code == 400 and message in r.json()["error"], r.json()


def test_removing_a_field_drops_it_from_the_screen(admin, seeded):
    t = template(admin)
    t["sections"][0]["fields"] = [f for f in t["sections"][0]["fields"] if f["key"] != "ver"]
    assert save(admin, t).status_code == 200
    assert "f:details|ver" not in Category.objects.get(key="portal").screen["cols"]


def test_screen_setup_is_checked(admin, seeded):
    t = template(admin)
    sc = {**t["screen"], "cols": ["name", "f:logins|pw"]}
    r = admin.post("/api/v1/masters/categories/portal/screen", sc)
    assert r.status_code == 400 and "Table columns" in r.json()["error"]
    sc = {**t["screen"], "cols": ["name", "f:details|url"], "label": "Portals", "order": 2}
    assert admin.post("/api/v1/masters/categories/portal/screen", sc).status_code == 200
    assert Category.objects.get(key="portal").screen["label"] == "Portals"


def test_new_category_starts_with_a_working_form(admin, seeded):
    r = admin.post("/api/v1/masters/categories", {"name": "SSL certificate", "owner_type": "logimax",
                                                   "access_type": "Shared password"})
    assert r.status_code == 200, r.content
    c = r.json()
    assert c["key"] == "ssl_certificate" and [s["title"] for s in c["sections"]] == ["Details", "Logins"]
    assert "client" not in c["screen"]["cols"]
    assert admin.post("/api/v1/masters/categories", {"name": "ssl certificate"}).status_code == 400


def test_switch_category_off(admin, seeded):
    assert admin.post("/api/v1/masters/categories/dlt/active", {"active": False}).json()["active"] is False
    assert not Category.objects.get(key="dlt").active


# ---------- committees, teams, option lists ----------


def test_committee_members_nda_and_minimum(admin, make_active_user):
    r = admin.post("/api/v1/masters/committees", {"name": "Client portals committee", "scope_note": "All clients"})
    cid = r.json()["committees"][0]["id"]
    for name in ("ravi", "priya"):
        make_active_user(name, "custodian")
    make_active_user("arun", "member")
    assert "not a committee member" in admin.post(f"/api/v1/masters/committees/{cid}/members",
                                                  {"username": "arun"}).json()["error"]
    for name in ("ravi", "priya"):
        assert admin.post(f"/api/v1/masters/committees/{cid}/members", {"username": name}).status_code == 200
    r = admin.post(f"/api/v1/masters/committees/{cid}/members/ravi/remove")
    assert r.status_code == 400 and "at least 2" in r.json()["error"]
    r = admin.post(f"/api/v1/masters/committees/{cid}/members/ravi/nda", {"signed_on": "2999-01-01"})
    assert "future" in r.json()["error"]
    r = admin.post(f"/api/v1/masters/committees/{cid}/members/ravi/nda", {"signed_on": "2026-10-12"})
    members = {m["username"]: m for m in r.json()["committees"][0]["members"]}
    assert members["ravi"]["nda_signed_on"] == "2026-10-12"
    assert AuditEvent.objects.filter(action="NDA recorded", target="ravi").exists()
    assert Committee.objects.get(pk=cid).members.count() == 2


def test_teams(admin):
    r = admin.post("/api/v1/masters/teams", {"name": "Support team"})
    tid = r.json()["teams"][0]["id"]
    assert admin.post("/api/v1/masters/teams", {"name": "support TEAM"}).status_code == 400
    r = admin.post(f"/api/v1/masters/teams/{tid}", {"name": "Support", "active": False})
    assert r.json()["teams"][0] == {**r.json()["teams"][0], "name": "Support", "active": False}


def test_option_lists_switch_off_and_move(admin):
    admin.post("/api/v1/masters/options", {"name": "Environment"})
    for v in ("Production", "Staging"):
        admin.post("/api/v1/masters/options/environment/values", {"value": v})
    assert admin.post("/api/v1/masters/options/environment/values", {"value": "production"}).status_code == 400
    ol = OptionList.objects.get(key="environment")
    staging = ol.values.get(value="Staging")
    r = admin.post(f"/api/v1/masters/options/values/{staging.id}", {"move": -1, "active": False})
    values = r.json()["lists"][0]["values"]
    assert [v["value"] for v in values] == ["Staging", "Production"] and values[0]["active"] is False


def test_masters_are_admin_only(signed_in):
    for role in ("member", "custodian", "iso", "mgmt"):
        b = signed_in(f"m{role}", role)
        assert b.get("/api/v1/masters/clients").status_code == 403
        assert b.get("/api/v1/masters/categories").status_code == 403
    assert ClientImport.objects.count() == 0
