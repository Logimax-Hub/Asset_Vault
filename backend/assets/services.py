"""Add, change and archive assets; check every value against the category's template.

What the server checks, because it can't read the secrets themselves:
- Values match the template: types, required fields, drop-down values, no secret value in plain text.
- Each changed login comes with a new item key version, encrypted text for its secret fields, and a sealed
  copy of the item key for exactly the people who must hold one (access.recipients). A save that would leave
  a Super admin or a custodian without a copy is refused, so the Vault never holds a password they can't open.
- Nothing secret is ever written to the audit log: only names, labels and which fields changed.
"""

import base64
import binascii
import re
import uuid
from datetime import date

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from audit.log import record
from common.errors import VaultError
from masters.models import SECRET_TYPES, Category, Client, OptionValue, TemplateField, TemplateSection
from policy import can

from . import access
from .models import Asset, AssetRow, KeyGrant, Login, LoginSecret

SEAL_BYTES = 32 + 48  # X25519 sealed box of a 32-byte item key
NONCE_BYTES = 24
MAX_CIPHERTEXT = 16 * 1024
MAX_ROWS = 50
MAX_LOGINS = 50
URL_RE = re.compile(r"^[a-z][a-z0-9+.-]{1,15}://\S+$", re.I)
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[0-9+()\-\s]{4,25}$")
NUMBER_RE = re.compile(r"^-?\d{1,15}(\.\d{1,6})?$")
TEXT_MAX = {"longtext": 4000}


# ---------- the template, read once per save ----------


class Template:
    def __init__(self, category: Category):
        self.category = category
        self.sections: list[TemplateSection] = list(category.sections.prefetch_related("fields__option_list"))
        self.fields: dict[str, list[TemplateField]] = {s.key: list(s.fields.all()) for s in self.sections}
        self.login_section = next((s for s in self.sections if s.holds_logins), None)
        self._options: dict[int, set[str]] = {}

    def options(self, f: TemplateField) -> set[str]:
        if f.option_list_id not in self._options:
            values = OptionValue.objects.filter(option_list_id=f.option_list_id, active=True)
            self._options[f.option_list_id] = set(values.values_list("value", flat=True))
        return self._options[f.option_list_id]

    def login_fields(self) -> list[TemplateField]:
        return self.fields.get(self.login_section.key, []) if self.login_section else []

    def label_field(self) -> TemplateField | None:
        return next((f for f in self.login_fields() if f.active and f.type not in SECRET_TYPES), None)


def _blank(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def clean_value(t: Template, f: TemplateField, v, old=None):
    """Returns the value to store (None for empty). Raises VaultError with a message for the person."""
    if f.type in SECRET_TYPES:
        if not _blank(v):
            raise VaultError(f"{f.label}: secret values must be encrypted in the browser. Reload the page.")
        return None
    if _blank(v):
        return None
    label = f.label
    if f.type == "yesno":
        if not isinstance(v, bool):
            raise VaultError(f"{label}: choose Yes or No.")
        return v
    if not isinstance(v, (str, int, float)) or isinstance(v, bool):
        raise VaultError(f"{label}: this value is not valid.")
    s = str(v).strip()
    if len(s) > TEXT_MAX.get(f.type, 300):
        raise VaultError(f"{label}: up to {TEXT_MAX.get(f.type, 300)} characters.")
    if f.type == "url" and not URL_RE.match(s):
        raise VaultError(f"{label}: enter a full address, for example https://admin.example.com")
    if f.type == "email" and not EMAIL_RE.match(s):
        raise VaultError(f"{label}: enter a valid email.")
    if f.type == "phone" and not PHONE_RE.match(s):
        raise VaultError(f"{label}: numbers, spaces, +, - and brackets only.")
    if f.type == "number":
        if not NUMBER_RE.match(s):
            raise VaultError(f"{label}: enter a number.")
        return s
    if f.type == "date":
        try:
            return date.fromisoformat(s).isoformat()
        except ValueError:
            raise VaultError(f"{label}: enter a date.") from None
    if f.type == "dropdown" and s not in t.options(f) and s != old:
        raise VaultError(f"{label}: choose one of the values in the list.")
    if f.type == "person":
        if s != old and not get_user_model().objects.filter(username=s, status="active").exists():
            raise VaultError(f"{label}: choose an active person.")
    return s


def clean_group(t: Template, section_key: str, data, old: dict | None, *, check_required: bool, where: str) -> dict:
    """One set of values (a section, a row or a login). Switched-off fields keep what they had."""
    if data is None:
        data = {}
    if not isinstance(data, dict):
        raise VaultError("Some values are not valid. Reload the page.")
    old = old or {}
    known = {f.key for f in t.fields.get(section_key, [])}
    if set(data) - known:
        raise VaultError("The form is out of date: the template changed. Reload the page.")
    out = {}
    for f in t.fields.get(section_key, []):
        if f.type in SECRET_TYPES:
            clean_value(t, f, data.get(f.key))  # refuses a plain-text secret
            continue
        if not f.active:
            if f.key in old:
                out[f.key] = old[f.key]
            continue
        v = clean_value(t, f, data.get(f.key), old.get(f.key))
        if v is None:
            if check_required and f.required:
                raise VaultError(f'{where}: fill in "{f.label}".')
            continue
        out[f.key] = v
    return out


def _next_expiry(t: Template, values: dict) -> date | None:
    dates = []
    for s in t.sections:
        if s.repeatable:
            continue
        for f in t.fields[s.key]:
            if f.track_expiry and f.type == "date" and values.get(s.key, {}).get(f.key):
                dates.append(date.fromisoformat(values[s.key][f.key]))
    return min(dates) if dates else None


# ---------- logins and their keys ----------


def _b64(d: dict, key: str, size: int | None = None, max_size: int | None = None) -> bytes:
    try:
        raw = base64.b64decode(str(d.get(key) or ""), validate=True)
    except (binascii.Error, ValueError):
        raise VaultError("The encrypted data is not valid. Reload the page and try again.") from None
    if not raw or (size and len(raw) != size) or (max_size and len(raw) > max_size):
        raise VaultError("The encrypted data is not valid. Reload the page and try again.")
    return raw


def _clean_secret(t: Template, s, *, version: int, recipients: dict, required_secrets: list[str], where: str) -> dict:
    """A new item key for one login: encrypted fields plus a sealed copy for each person who must hold one."""
    if not isinstance(s, dict):
        raise VaultError("The encrypted data is not valid. Reload the page and try again.")
    if s.get("key_version") != version:
        raise VaultError("Someone else changed this login meanwhile. Reload the page and type the password again.", 409)
    secret_keys = {f.key for f in t.login_fields() if f.type in SECRET_TYPES and f.active}
    fields = s.get("fields") or {}
    if not isinstance(fields, dict) or set(fields) - secret_keys:
        raise VaultError("The form is out of date: the template changed. Reload the page.")
    for k in required_secrets:
        if k not in fields:
            label = next(f.label for f in t.login_fields() if f.key == k)
            raise VaultError(f'{where}: fill in "{label}".')
    clean_fields = {
        k: (_b64(v, "nonce", NONCE_BYTES), _b64(v, "ct", max_size=MAX_CIPHERTEXT))
        for k, v in fields.items() if isinstance(v, dict)
    }
    if len(clean_fields) != len(fields):
        raise VaultError("The encrypted data is not valid. Reload the page and try again.")
    grants = s.get("grants") or []
    if not isinstance(grants, list):
        raise VaultError("The encrypted data is not valid. Reload the page and try again.")
    by_name = {}
    for g in grants:
        if not isinstance(g, dict) or not isinstance(g.get("username"), str):
            raise VaultError("The encrypted data is not valid. Reload the page and try again.")
        by_name[g["username"]] = _b64(g, "sealed_key", SEAL_BYTES)
    wanted = {u.username: (u, why) for u, why in recipients.values()}
    if set(by_name) != set(wanted):
        raise VaultError("The people who hold this login changed while you were typing. "
                         "Reload the page and save again.", 409)
    return {"fields": clean_fields, "grants": [(wanted[n][0], wanted[n][1], by_name[n]) for n in by_name]}


def _store_secret(login: Login, sec: dict, *, by) -> None:
    now = timezone.now()
    # The old item key is gone for good: wipe its sealed copies and the old encrypted text.
    login.grants.filter(status="active").update(status="ended", ended_at=now, sealed_key=b"",
                                                end_reason="New password saved")
    login.secrets.all().delete()
    for k, (nonce, ct) in sec["fields"].items():
        LoginSecret.objects.create(login=login, field_key=k, key_version=login.key_version, nonce=nonce, ciphertext=ct)
    for user, why, sealed in sec["grants"]:
        KeyGrant.objects.create(login=login, user=user, key_version=login.key_version, sealed_key=sealed,
                                reason=why, created_by=by)
    login.password_changed_at = now
    login.save(update_fields=["password_changed_at"])


def _remove_login(login: Login, *, why: str) -> None:
    now = timezone.now()
    login.grants.filter(status="active").update(status="ended", ended_at=now, sealed_key=b"", end_reason=why)
    login.secrets.all().delete()
    login.active, login.removed_at = False, now
    login.save(update_fields=["active", "removed_at"])


# ---------- add and change ----------


def _owner_and_client(d: dict, c: Category) -> tuple[str, Client | None]:
    owner = d.get("owner")
    if owner not in ("client", "logimax"):
        raise VaultError("Choose who owns it: a client or Logimax.")
    if c.owner_type not in ("both", owner):
        raise VaultError(f"{c.name} assets can't be owned by {'a client' if owner == 'client' else 'Logimax'}.")
    if owner == "logimax":
        return owner, None
    client = Client.objects.filter(pk=d.get("client"), status="active").first() if isinstance(d.get("client"), int) \
        else None
    if client is None:
        raise VaultError("Choose an active client.")
    return owner, client


def _name(d: dict) -> str:
    name = d.get("name")
    name = re.sub(r"\s+", " ", name.strip()) if isinstance(name, str) else ""
    if not name:
        raise VaultError("Give the asset a name.")
    if len(name) > 120:
        raise VaultError("Asset name: up to 120 characters.")
    return name


def _clean_body(t: Template, d: dict, asset: Asset | None) -> dict:
    """Values, rows and login values (not the keys yet)."""
    values_in = d.get("values") or {}
    rows_in = d.get("rows") or {}
    if not isinstance(values_in, dict) or not isinstance(rows_in, dict):
        raise VaultError("Some values are not valid. Reload the page.")
    values, rows = {}, {}
    old_values = asset.values if asset else {}
    old_rows: dict[str, list] = {}
    if asset:
        for r in asset.rows.all():
            old_rows.setdefault(r.section_key, []).append(r.values)
    for s in t.sections:
        if s.holds_logins:
            continue
        if not s.repeatable:
            values[s.key] = clean_group(t, s.key, values_in.get(s.key), old_values.get(s.key),
                                        check_required=True, where=s.title)
            continue
        items = rows_in.get(s.key) or []
        if not isinstance(items, list) or len(items) > MAX_ROWS:
            raise VaultError(f"{s.title}: up to {MAX_ROWS} rows.")
        kept = []
        for i, item in enumerate(items, start=1):
            if isinstance(item, dict) and all(_blank(v) for v in item.values()):
                continue  # an empty row is dropped
            old = old_rows.get(s.key, [])
            kept.append(clean_group(t, s.key, item, old[i - 1] if i <= len(old) else None,
                                    check_required=True, where=f"{s.title}, row {i}"))
        rows[s.key] = kept
    unknown = (set(values_in) | set(rows_in)) - {s.key for s in t.sections}
    if unknown:
        raise VaultError("The form is out of date: the template changed. Reload the page.")
    return {"values": values, "rows": rows}


def _clean_logins(t: Template, d: dict, asset: Asset | None, recipients: dict) -> list[dict]:
    items = d.get("logins") or []
    if not isinstance(items, list) or len(items) > MAX_LOGINS:
        raise VaultError(f"Up to {MAX_LOGINS} logins per asset.")
    if items and t.login_section is None:
        raise VaultError("This category has no logins section.")
    existing = {lg.id: lg for lg in asset.logins.filter(active=True)} if asset else {}
    label_field = t.label_field()
    required_secrets = [f.key for f in t.login_fields() if f.type in SECRET_TYPES and f.active and f.required]
    seen_uids, out = set(), []
    for i, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            raise VaultError("Some logins are not valid. Reload the page.")
        old = existing.get(item.get("id")) if item.get("id") is not None else None
        if item.get("id") is not None and old is None:
            raise VaultError("A login was removed meanwhile. Reload the page.", 409)
        try:
            uid = uuid.UUID(str(item.get("uid")))
        except ValueError:
            raise VaultError("Some logins are not valid. Reload the page.") from None
        if uid in seen_uids or (old is not None and old.uid != uid):
            raise VaultError("Some logins are not valid. Reload the page.")
        if old is None and Login.objects.filter(uid=uid).exists():
            raise VaultError("Some logins are not valid. Reload the page.")
        seen_uids.add(uid)
        where = f"Login {i}"
        vals = clean_group(t, t.login_section.key, item.get("values"), old.values if old else None,
                           check_required=True, where=where)
        label = str(vals.get(label_field.key, "")).strip() if label_field else ""
        if not label:
            name_field = label_field.label if label_field else "first field"
            raise VaultError(f"{where}: every login needs a name ({name_field}).")
        privileged = item.get("privileged") is True
        secret = item.get("secret")
        version = (old.key_version + 1) if old else 1
        if secret is None:
            if old is None and required_secrets:
                missing = next(f.label for f in t.login_fields() if f.key == required_secrets[0])
                raise VaultError(f'{where} ({label}): fill in "{missing}".')
            sec = None
        else:
            sec = _clean_secret(t, secret, version=version, recipients=recipients,
                                required_secrets=required_secrets, where=f"{where} ({label})")
        out.append({"old": old, "uid": uid, "values": vals, "label": label[:120], "privileged": privileged,
                    "secret": sec, "version": version})
    return out


def _check_scope(by, owner, client, category) -> None:
    if not access.in_scope(by, owner=owner, client_id=client.pk if client else None, category_id=category.pk):
        raise VaultError("This client, Logimax or category is outside your scope.", 403)


@transaction.atomic
def create_asset(d: dict, *, by, request=None) -> Asset:
    if not isinstance(d, dict):
        raise VaultError("Nothing to save.")
    c = Category.objects.filter(key=str(d.get("category") or ""), active=True).first()
    if c is None:
        raise VaultError("Choose an active category.")
    owner, client = _owner_and_client(d, c)
    _check_scope(by, owner, client, c)
    t = Template(c)
    name = _name(d)
    body = _clean_body(t, d, None)
    recips = access.recipients(c.default_committee_id)
    logins = _clean_logins(t, d, None, recips)
    now = timezone.now()
    a = Asset.objects.create(category=c, owner=owner, client=client, name=name, committee=c.default_committee,
                             values=body["values"], next_expiry=_next_expiry(t, body["values"]),
                             created_by=by, updated_by=by, created_at=now, updated_at=now)
    _save_rows(a, body["rows"])
    for i, lg in enumerate(logins, start=1):
        _save_new_login(a, t, lg, i, by=by)
    record("Asset created", actor=by, target=f"asset {a.pk}",
           detail=f"{a.name} · {c.name} · {client.name if client else 'Logimax'} · {len(logins)} login(s)",
           request=request)
    return a


def _save_rows(a: Asset, rows: dict) -> None:
    a.rows.all().delete()
    for key, items in rows.items():
        for i, v in enumerate(items, start=1):
            AssetRow.objects.create(asset=a, section_key=key, sort=i, values=v)


def _save_new_login(a: Asset, t: Template, lg: dict, sort: int, *, by) -> Login:
    login = Login.objects.create(asset=a, uid=lg["uid"], section_key=t.login_section.key, label=lg["label"],
                                 values=lg["values"], privileged=lg["privileged"], sort=sort, key_version=1)
    if lg["secret"]:
        _store_secret(login, lg["secret"], by=by)
    return login


@transaction.atomic
def update_asset(a: Asset, d: dict, *, by, request=None) -> Asset:
    a = Asset.objects.select_for_update().get(pk=a.pk)
    if a.status != "active":
        raise VaultError("This asset is archived. It can't be changed.")
    if not isinstance(d, dict):
        raise VaultError("Nothing to save.")
    if not access.can_edit(by, a):
        raise VaultError("This asset is outside your scope.", 403)
    for key, now_value in (("owner", a.owner), ("client", a.client_id), ("category", a.category.key)):
        if key in d and d[key] != now_value:
            raise VaultError("Owner, client and category can't change. Archive this asset and add a new one.")
    t = Template(a.category)
    name = _name(d)
    body = _clean_body(t, d, a)
    recips = access.recipients(a.committee_id)
    logins = _clean_logins(t, d, a, recips)

    changes = []
    if name != a.name:
        changes.append("name")
    label_of = {f"{s.key}|{f.key}": f.label for s in t.sections for f in t.fields[s.key]}
    for s_key in set(body["values"]) | set(a.values):
        before, after = a.values.get(s_key, {}), body["values"].get(s_key, {})
        changes += [label_of.get(f"{s_key}|{k}", k) for k in sorted(set(before) | set(after))
                    if before.get(k) != after.get(k)]
    old_rows = {}
    for r in a.rows.all():
        old_rows.setdefault(r.section_key, []).append(r.values)
    changes += [s.title for s in t.sections if s.repeatable and not s.holds_logins
                and old_rows.get(s.key, []) != body["rows"].get(s.key, [])]

    a.name, a.values = name, body["values"]
    a.next_expiry = _next_expiry(t, body["values"])
    a.updated_by, a.updated_at = by, timezone.now()
    a.save()
    _save_rows(a, body["rows"])

    kept = set()
    for i, lg in enumerate(logins, start=1):
        old = lg["old"]
        if old is None:
            kept.add(_save_new_login(a, t, lg, i, by=by).pk)
            changes.append(f"login added: {lg['label']}")
            continue
        kept.add(old.pk)
        if (old.values, old.label, old.privileged) != (lg["values"], lg["label"], lg["privileged"]):
            changes.append(f"login {lg['label']}: details")
        old.values, old.label, old.privileged, old.sort = lg["values"], lg["label"], lg["privileged"], i
        if lg["secret"]:
            old.key_version = lg["version"]
            old.save()
            _store_secret(old, lg["secret"], by=by)
            changes.append(f"login {lg['label']}: new password")
        else:
            old.save()
    for gone in a.logins.filter(active=True).exclude(pk__in=kept):
        _remove_login(gone, why="Login removed from the asset")
        changes.append(f"login removed: {gone.label}")
    record("Asset changed", actor=by, target=f"asset {a.pk}",
           detail=f"{a.name}: " + (", ".join(changes) if changes else "no visible change"), request=request)
    return a


@transaction.atomic
def archive_asset(a: Asset, reason, *, by, request=None) -> Asset:
    a = Asset.objects.select_for_update().get(pk=a.pk)
    if a.status != "active":
        raise VaultError("This asset is already archived.")
    if not access.can_archive(by, a):
        raise VaultError("This asset is outside your scope.", 403)
    reason = reason.strip() if isinstance(reason, str) else ""
    if len(reason) < 3 or len(reason) > 300:
        raise VaultError("Give a reason, for example 'Client stopped using the product'.")
    a.status, a.archived_at, a.archived_by, a.archive_reason = "archived", timezone.now(), by, reason
    a.save(update_fields=["status", "archived_at", "archived_by", "archive_reason"])
    record("Asset archived", actor=by, target=f"asset {a.pk}", detail=f"{a.name}: {reason}", request=request)
    return a


# ---------- withdrawing copies when a person loses the reason to hold them ----------


def sync_user(user, *, by=None, request=None) -> int:
    """Ends the sealed copies a person no longer qualifies for (role changed, left the committee, inactive).

    A Super admin's copy that is still justified as a custodian is kept under that reason. Returns how many ended.
    """
    ended = 0
    now = timezone.now()
    grants = KeyGrant.objects.filter(user=user, status="active").select_related("login__asset")
    if user.is_active:  # a leaver loses every copy; anyone else only the copies their role or committee gave
        grants = grants.filter(reason__in=("super_admin", "custodian"))
    for g in grants:
        why = access.reason_for(user, g.login.asset) if g.reason != "holder" else None
        if why == g.reason:
            continue
        if why is not None:
            g.reason = why
            g.save(update_fields=["reason"])
            continue
        g.status, g.ended_at, g.sealed_key, g.end_reason = "ended", now, b"", "No longer Super admin or custodian"
        g.save(update_fields=["status", "ended_at", "sealed_key", "end_reason"])
        ended += 1
    if ended:
        record("Sealed copies withdrawn", actor=by, actor_name="" if by else "system", target=user.username,
               detail=f"{ended} login key(s)", request=request)
    return ended


def can_reveal_kind(user) -> bool:
    return can(user, "secrets.reveal_scope") or can(user, "secrets.reveal_own")
