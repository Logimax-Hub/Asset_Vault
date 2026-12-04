"""Categories and their templates: the form, the default logins and the list screen (prototype: Masters).

Rules kept from the plan and the prototype:
- Secret fields hold encrypted text only. They live in the section that holds logins, and can never
  be shown in a list, filtered or searched.
- Fields in use can only be switched off, never deleted (Design section 13).
- One section at most holds logins; it is always repeatable, and its first field names the login.
"""

import re

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from audit.log import record
from common.errors import VaultError

from .models import (
    ACCESS_TYPES,
    FIELD_TYPES,
    OWNER_CHOICES,
    SECRET_TYPES,
    Category,
    Committee,
    OptionList,
    Team,
    TemplateDefaultLogin,
    TemplateField,
    TemplateSection,
    default_screen,
)
from .usage import category_in_use, field_in_use

TYPE_KEYS = {k for k, _ in FIELD_TYPES}
OWNER_KEYS = {k for k, _ in OWNER_CHOICES}
BUILTIN_COLS = {
    "owner": "Owner / client",
    "client": "Client",
    "name": "Asset",
    "committee": "Committee",
    "logins": "Logins",
    "expiry": "Next renewal",
}
GROUPS = {"none", "client", "owner"}
SORTS = {"name", "client", "expiry"}


def _text(d: dict, key: str, label: str, max_len: int, required: bool = True) -> str:
    v = d.get(key)
    v = v.strip() if isinstance(v, str) else ""
    if required and not v:
        raise VaultError(f"{label} is missing.")
    if len(v) > max_len:
        raise VaultError(f"{label}: up to {max_len} characters.")
    return v


def _flag(d: dict, key: str) -> bool:
    return d.get(key) is True


def _days(d: dict, key: str, label: str):
    v = d.get(key)
    if v is None or v == "":
        return None
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 730:
        raise VaultError(f"{label}: a number of days from 0 to 730, or empty to use the default in Settings.")
    return v


def unique_key(base: str, taken: set[str], fallback: str) -> str:
    key = slugify(base).replace("-", "_")[:30] or fallback
    if not re.match(r"^[a-z]", key):
        key = f"{fallback}_{key}"[:30]
    out, n = key, 2
    while out in taken:
        out = f"{key[:27]}_{n}"
        n += 1
    taken.add(out)
    return out


# ---------- reading ----------


def field_json(f: TemplateField) -> dict:
    return {
        "id": f.id,
        "key": f.key,
        "label": f.label,
        "type": f.type,
        "option_list": f.option_list.key if f.option_list_id else None,
        "required": f.required,
        "track_expiry": f.track_expiry,
        "show_in_list": f.show_in_list,
        "searchable": f.searchable,
        "active": f.active,
        "in_use": field_in_use(f),
    }


def category_json(c: Category, full: bool = True) -> dict:
    sections = list(c.sections.prefetch_related("fields__option_list").all())
    fields = [f for s in sections for f in s.fields.all()]
    out = {
        "id": c.id,
        "key": c.key,
        "name": c.name,
        "owner_type": c.owner_type,
        "access_type": c.access_type,
        "product_api": c.product_api,
        "active": c.active,
        "exit_steps": c.exit_steps,
        "default_committee": c.default_committee_id,
        "default_committee_name": c.default_committee.name if c.default_committee_id else None,
        "reminder_rule": c.reminder_rule_id,
        "reminder_rule_name": c.reminder_rule.name if c.reminder_rule_id else None,
        "rotation_days": c.rotation_days,
        "privileged_rotation_days": c.privileged_rotation_days,
        "approval_steps": c.approval_steps,
        "screen": c.screen,
        "section_count": len(sections),
        "field_count": sum(1 for f in fields if f.active),
        "in_use": category_in_use(c),
    }
    if full:
        out["sections"] = [
            {
                "id": s.id,
                "key": s.key,
                "title": s.title,
                "repeatable": s.repeatable,
                "holds_logins": s.holds_logins,
                "fields": [field_json(f) for f in s.fields.all()],
            }
            for s in sections
        ]
        out["default_logins"] = [
            {"label": d.label, "privileged": d.privileged, "team": d.team_id}
            for d in c.default_logins.all()
        ]
        out["col_options"] = [{"key": k, "label": lbl} for k, lbl in col_options(c)]
        out["filter_options"] = [{"key": k, "label": lbl} for k, lbl in filter_options(c)]
    return out


def col_options(c: Category) -> list[tuple[str, str]]:
    out = [(k, v) for k, v in BUILTIN_COLS.items() if not (k == "client" and c.owner_type == "logimax")]
    for s in c.sections.filter(repeatable=False):
        for f in s.fields.filter(active=True).exclude(type__in=SECRET_TYPES):
            out.append((f"f:{s.key}|{f.key}", f.label))
    return out


def filter_options(c: Category) -> list[tuple[str, str]]:
    out = []
    if c.owner_type == "both":
        out.append(("owner", "Owner"))
    if c.owner_type != "logimax":
        out.append(("client", "Client"))
    for s in c.sections.filter(repeatable=False):
        for f in s.fields.filter(active=True, type__in=("dropdown", "yesno")):
            out.append((f"f:{s.key}|{f.key}", f.label))
    if TemplateField.objects.filter(section__category=c, active=True, track_expiry=True).exists():
        out.append(("expiry", "Renewal window"))
    return out


# ---------- creating ----------


@transaction.atomic
def create_category(data: dict, *, by, request=None) -> Category:
    name = _text(data, "name", "Name", 80)
    owner = data.get("owner_type") or "client"
    access = data.get("access_type") or ACCESS_TYPES[0]
    if owner not in OWNER_KEYS:
        raise VaultError("Choose who can own it.")
    if access not in ACCESS_TYPES:
        raise VaultError("Choose an access type.")
    if Category.objects.filter(name__iexact=name).exists():
        raise VaultError("Another category already has this name.")
    key = unique_key(name, set(Category.objects.values_list("key", flat=True)), "cat")
    screen = default_screen()
    screen["label"] = name
    screen["cols"] = ["name", "logins"] if owner == "logimax" else ["client", "name", "logins"]
    c = Category.objects.create(key=key, name=name, owner_type=owner, access_type=access, screen=screen,
                                exit_steps=["Change the password", "End open sessions"])
    s1 = TemplateSection.objects.create(category=c, key="details", title="Details", sort=1)
    TemplateField.objects.create(section=s1, key="url", label="URL", type="url", show_in_list=True, sort=1)
    s2 = TemplateSection.objects.create(category=c, key="logins", title="Logins", sort=2,
                                        repeatable=True, holds_logins=True)
    TemplateField.objects.create(section=s2, key="role", label="Login", type="text", required=True, sort=1)
    TemplateField.objects.create(section=s2, key="user", label="Username", type="text", sort=2)
    TemplateField.objects.create(section=s2, key="pw", label="Password", type="secret", sort=3)
    record("Category created", actor=by, target=name, detail=f"{dict(OWNER_CHOICES)[owner]} · {access}",
           request=request)
    return c


# ---------- saving the whole template ----------


@transaction.atomic
def save_template(c: Category, data: dict, *, by, request=None) -> Category:
    c = Category.objects.select_for_update().get(pk=c.pk)
    name = _text(data, "name", "Name", 80)
    if Category.objects.filter(name__iexact=name).exclude(pk=c.pk).exists():
        raise VaultError("Another category already has this name.")
    owner = data.get("owner_type")
    if owner not in OWNER_KEYS:
        raise VaultError("Choose who can own it.")
    if owner != c.owner_type and category_in_use(c):
        raise VaultError("Assets already use this category, so who can own it can't change.")
    access = data.get("access_type")
    if access not in ACCESS_TYPES:
        raise VaultError("Choose an access type.")
    steps = data.get("exit_steps")
    if not isinstance(steps, list) or any(not isinstance(x, str) for x in steps):
        raise VaultError("Exit checklist: one step per line.")
    steps = [x.strip()[:200] for x in steps if x.strip()]
    if not steps:
        raise VaultError("Exit checklist: add at least one step, for example 'Change the password'.")
    if len(steps) > 20:
        raise VaultError("Exit checklist: up to 20 steps.")

    committee_id = data.get("default_committee")
    committee = None
    if committee_id not in (None, ""):
        committee = Committee.objects.filter(pk=committee_id, active=True).first()
        if committee is None:
            raise VaultError("Choose an active committee, or none.")
    rule = None
    if data.get("reminder_rule") not in (None, ""):
        from vaultsettings.models import ReminderRule

        rule = ReminderRule.objects.filter(pk=data.get("reminder_rule")).first()
        if rule is None:
            raise VaultError("Choose a reminder rule, or the default.")

    before = category_json(c)
    c.name, c.owner_type, c.access_type = name, owner, access
    c.product_api = _flag(data, "product_api")
    c.exit_steps = steps
    c.default_committee, c.reminder_rule = committee, rule
    c.rotation_days = _days(data, "rotation_days", "Rotation period")
    c.privileged_rotation_days = _days(data, "privileged_rotation_days", "Privileged rotation period")
    steps_n = data.get("approval_steps", c.approval_steps)
    if steps_n not in (1, 2) or isinstance(steps_n, bool):
        raise VaultError("Approval steps: choose 1 or 2.")
    c.approval_steps = steps_n
    c.updated_at = timezone.now()
    c.save()

    _save_sections(c, data.get("sections"))
    _save_default_logins(c, data.get("default_logins"))
    _prune_screen(c)

    after = category_json(c)
    record("Template changed", actor=by, target=c.name, detail=_diff_text(before, after), request=request)
    return c


def _save_sections(c: Category, sections) -> None:
    if not isinstance(sections, list) or not sections:
        raise VaultError("Add at least one section.")
    if len(sections) > 20:
        raise VaultError("Up to 20 sections.")
    existing_s = {s.id: s for s in c.sections.all()}
    existing_f = {f.id: f for f in TemplateField.objects.filter(section__category=c)}
    s_keys = {s.key for s in existing_s.values()}
    kept_s, kept_f = set(), set()
    login_sections = 0

    for si, sd in enumerate(sections, start=1):
        if not isinstance(sd, dict):
            raise VaultError("A section is not valid.")
        title = _text(sd, "title", f"Section {si} title", 80)
        holds = _flag(sd, "holds_logins")
        repeat = holds or _flag(sd, "repeatable")
        login_sections += holds
        sid = sd.get("id")
        if sid is not None:
            s = existing_s.get(sid)
            if s is None:
                raise VaultError("A section does not belong to this category. Reload the page.")
            if s.holds_logins != holds and _section_in_use(s, existing_f):
                raise VaultError(f"'{title}' is in use, so whether it holds logins can't change.")
            if s.repeatable != repeat and _section_in_use(s, existing_f):
                raise VaultError(f"'{title}' is in use, so whether it repeats can't change.")
        else:
            s = TemplateSection(category=c, key=unique_key(title, s_keys, "section"))
        s.title, s.sort, s.repeatable, s.holds_logins = title, si, repeat, holds
        s.save()
        kept_s.add(s.id)

        fields = sd.get("fields")
        if not isinstance(fields, list) or not fields:
            raise VaultError(f"'{title}': add at least one field.")
        if len(fields) > 40:
            raise VaultError(f"'{title}': up to 40 fields.")
        f_keys = set(TemplateField.objects.filter(section=s).values_list("key", flat=True))
        active_count = 0
        for fi, fd in enumerate(fields, start=1):
            f = _save_field(s, fd, fi, existing_f, f_keys, title)
            kept_f.add(f.id)
            active_count += f.active
            if holds and fi == 1 and (f.is_secret or not f.required or not f.active):
                raise VaultError(f"'{title}': the first field names each login, so it must be a required, "
                                 "non-secret field that is switched on.")
        if not active_count:
            raise VaultError(f"'{title}': at least one field must be switched on.")

    if login_sections > 1:
        raise VaultError("Only one section can hold logins.")
    for fid, f in existing_f.items():
        if fid not in kept_f:
            if field_in_use(f):
                raise VaultError(f"'{f.label}' is in use, so it can only be switched off.")
            f.delete()
    for sid, s in existing_s.items():
        if sid not in kept_s:
            s.delete()


def _section_in_use(s: TemplateSection, existing_f: dict) -> bool:
    return any(field_in_use(f) for f in existing_f.values() if f.section_id == s.id)


def _save_field(s: TemplateSection, fd, fi: int, existing_f: dict, f_keys: set, title: str) -> TemplateField:
    if not isinstance(fd, dict):
        raise VaultError(f"'{title}': a field is not valid.")
    label = _text(fd, "label", f"'{title}' field {fi} name", 80)
    ftype = fd.get("type")
    if ftype not in TYPE_KEYS:
        raise VaultError(f"'{label}': choose a field type.")
    fid = fd.get("id")
    if fid is not None:
        f = existing_f.get(fid)
        if f is None:
            raise VaultError("A field does not belong to this category. Reload the page.")
        if f.section_id != s.id and field_in_use(f):
            raise VaultError(f"'{label}' is in use, so it can't move to another section.")
        if f.type != ftype and field_in_use(f) and ((f.type in SECRET_TYPES) != (ftype in SECRET_TYPES)):
            raise VaultError(f"'{label}' is in use, so it can't change between secret and not secret.")
        if f.section_id != s.id:
            f.key = unique_key(label, f_keys, "field")
            f.section = s
    else:
        f = TemplateField(section=s, key=unique_key(label, f_keys, "field"))
    secret = ftype in SECRET_TYPES
    if secret and not s.holds_logins:
        raise VaultError(f"'{label}': secret fields go in the section that holds logins, where they are "
                         "encrypted per login.")
    opt = None
    if ftype == "dropdown":
        opt = OptionList.objects.filter(key=fd.get("option_list") or "").first()
        if opt is None:
            raise VaultError(f"'{label}': choose the option list for the drop-down.")
    f.label, f.type, f.option_list, f.sort = label, ftype, opt, fi
    f.required = _flag(fd, "required")
    f.track_expiry = ftype == "date" and _flag(fd, "track_expiry")
    f.show_in_list = not secret and not s.repeatable and _flag(fd, "show_in_list")
    f.searchable = not secret and _flag(fd, "searchable")
    f.active = fd.get("active") is not False
    f.save()
    return f


def _save_default_logins(c: Category, rows) -> None:
    if rows is None:
        rows = []
    if not isinstance(rows, list) or len(rows) > 20:
        raise VaultError("Default logins: up to 20.")
    has_login_section = c.sections.filter(holds_logins=True).exists()
    if rows and not has_login_section:
        raise VaultError("Default logins need a section that holds logins.")
    c.default_logins.all().delete()
    seen = set()
    for i, r in enumerate(rows, start=1):
        if not isinstance(r, dict):
            raise VaultError("A default login is not valid.")
        label = _text(r, "label", f"Default login {i}", 80)
        if label.lower() in seen:
            raise VaultError(f"Default login '{label}' is listed twice.")
        seen.add(label.lower())
        team = None
        if r.get("team") not in (None, ""):
            team = Team.objects.filter(pk=r.get("team"), active=True).first()
            if team is None:
                raise VaultError(f"Default login '{label}': choose an active team, or none.")
        privileged = _flag(r, "privileged")
        if privileged and team is not None:
            raise VaultError(f"'{label}' is privileged, so it can't go to a whole team by default.")
        TemplateDefaultLogin.objects.create(category=c, label=label, privileged=privileged, team=team, sort=i)


def _prune_screen(c: Category) -> None:
    """Drops columns and filters that point to fields that are gone, switched off or secret."""
    sc = {**default_screen(), **(c.screen or {})}
    cols = {k for k, _ in col_options(c)}
    filters = {k for k, _ in filter_options(c)}
    sc["cols"] = [k for k in sc.get("cols", []) if k in cols] or ["name"]
    sc["filters"] = [k for k in sc.get("filters", []) if k in filters]
    if c.owner_type == "logimax" and sc.get("group") == "client":
        sc["group"] = "none"
    c.screen = sc
    c.save(update_fields=["screen"])


def _diff_text(before: dict, after: dict) -> str:
    parts = []
    for k, label in (("name", "name"), ("owner_type", "owner"), ("access_type", "access type"),
                     ("product_api", "product API"), ("default_committee_name", "committee"),
                     ("reminder_rule_name", "reminder rule"), ("rotation_days", "rotation"),
                     ("privileged_rotation_days", "privileged rotation"), ("approval_steps", "approval steps")):
        if before[k] != after[k]:
            parts.append(f"{label}: {before[k]} → {after[k]}")
    bf = {f["id"]: f for s in before["sections"] for f in s["fields"]}
    af = {f["id"]: f for s in after["sections"] for f in s["fields"]}
    added = [af[i]["label"] for i in af if i not in bf]
    removed = [bf[i]["label"] for i in bf if i not in af]
    changed = [af[i]["label"] for i in af if i in bf and {**af[i], "in_use": 0} != {**bf[i], "in_use": 0}]
    if added:
        parts.append("added " + ", ".join(added))
    if removed:
        parts.append("removed " + ", ".join(removed))
    if changed:
        parts.append("changed " + ", ".join(changed))
    if before["exit_steps"] != after["exit_steps"]:
        parts.append("exit checklist")
    if before["default_logins"] != after["default_logins"]:
        parts.append("default logins")
    return "; ".join(parts) or "No visible change"


# ---------- the list screen and menu ----------


def save_screen(c: Category, data: dict, *, by, request=None) -> Category:
    if not isinstance(data, dict):
        raise VaultError("The screen settings are not valid.")
    menu = _flag(data, "menu")
    label = _text(data, "label", "Menu and page name", 60, required=menu) or c.name
    desc = _text(data, "desc", "Line under the page title", 200, required=False)
    order = data.get("order")
    if isinstance(order, bool) or not isinstance(order, int) or not 1 <= order <= 99:
        raise VaultError("Position in the menu: a number from 1 to 99.")
    col_keys = [k for k, _ in col_options(c)]
    filter_keys = [k for k, _ in filter_options(c)]
    cols = data.get("cols")
    if not isinstance(cols, list) or not cols or len(set(cols)) != len(cols) or any(k not in col_keys for k in cols):
        raise VaultError("Table columns: tick at least one column from the list.")
    filters = data.get("filters") or []
    if not isinstance(filters, list) or any(k not in filter_keys for k in filters):
        raise VaultError("Filters: pick from the list.")
    group, sort = data.get("group"), data.get("sort")
    if group not in GROUPS or (group == "client" and c.owner_type == "logimax"):
        raise VaultError("Choose how to group the rows.")
    if sort not in SORTS:
        raise VaultError("Choose how to sort the rows.")
    c.screen = {"menu": menu, "label": label, "order": order, "desc": desc, "cols": cols,
                "filters": list(dict.fromkeys(filters)), "group": group, "sort": sort,
                "tiles": _flag(data, "tiles")}
    c.updated_at = timezone.now()
    c.save(update_fields=["screen", "updated_at"])
    record("Category screen changed", actor=by, target=c.name,
           detail=f"{'In the menu as ' + label if menu else 'Not in the menu'}; {len(cols)} columns", request=request)
    return c


def set_active(c: Category, active: bool, *, by, request=None) -> Category:
    c.active = active
    c.updated_at = timezone.now()
    c.save(update_fields=["active", "updated_at"])
    record("Category switched on" if active else "Category switched off", actor=by, target=c.name, request=request)
    return c
