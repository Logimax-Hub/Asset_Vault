"""What the API sends for assets. Never a readable secret: secret fields only say that they are set."""

import base64

from django.contrib.auth import get_user_model
from django.db.models import Count, Q

from masters.models import Category, Client, OptionList
from masters.templates import category_json
from policy import can, is_super

from . import access
from .models import Asset, KeyGrant


def b64(raw) -> str | None:
    return base64.b64encode(bytes(raw)).decode() if raw is not None else None


def _iso(dt):
    return dt.isoformat() if dt else None


def _who(u):
    return u.full_name if u is not None else None


def _list_fields(category_ids) -> dict[int, list[tuple[str, str, str, bool, bool]]]:
    """Per category: (section, field, type, show_in_list, searchable) of non-repeating, non-secret fields."""
    from masters.models import SECRET_TYPES, TemplateField

    out: dict[int, list] = {}
    for f in (TemplateField.objects.filter(section__category_id__in=category_ids, section__repeatable=False,
                                           active=True).exclude(type__in=SECRET_TYPES)
              .select_related("section").order_by("section__sort", "sort")):
        if f.show_in_list or f.searchable:
            out.setdefault(f.section.category_id, []).append(
                (f.section.key, f.key, f.type, f.show_in_list, f.searchable))
    return out


def _text(v, ftype) -> str:
    if ftype == "yesno":
        return "Yes" if v else "No"
    return str(v)


def list_rows(qs, by) -> list[dict]:
    qs = list(qs.select_related("category", "client", "committee").annotate(
        login_count=Count("logins", filter=Q(logins__active=True), distinct=True),
    ))
    fields = _list_fields({a.category_id for a in qs})
    rows = []
    for a in qs:
        summary, search = [], [a.name, a.category.name, a.client.name if a.client_id else "Logimax"]
        for sec, key, ftype, in_list, searchable in fields.get(a.category_id, []):
            v = a.values.get(sec, {}).get(key)
            if v in (None, ""):
                continue
            if in_list:
                summary.append(_text(v, ftype))
            if in_list or searchable:
                search.append(_text(v, ftype))
        rows.append((a, summary, " ".join(search).lower()))
    return _rows_json(rows, qs, by)


def _rows_json(rows, qs, by) -> list[dict]:
    if not rows:
        return []
    qs_ids = [a.id for a, _, _ in rows]
    held = dict(
        KeyGrant.objects.filter(user=by, status="active", login__active=True, login__asset_id__in=qs_ids)
        .values_list("login__asset_id").annotate(n=Count("login", distinct=True))
    )
    return [{
        "id": a.id,
        "name": a.name,
        "owner": a.owner,
        "client": {"id": a.client_id, "code": a.client.code, "name": a.client.name} if a.client_id else None,
        "category": {"key": a.category.key, "name": a.category.name},
        "committee": a.committee.name if a.committee_id else None,
        "values": a.values,
        "summary": summary,
        "search": search,
        "next_expiry": a.next_expiry.isoformat() if a.next_expiry else None,
        "status": a.status,
        "logins": a.login_count,
        "held": held.get(a.id, 0),
    } for a, summary, search in rows]


def detail(a: Asset, by) -> dict:
    from .reveal import reveal_allowed

    rows: dict[str, list] = {}
    for r in a.rows.all():
        rows.setdefault(r.section_key, []).append(r.values)
    logins = []
    for lg in a.logins.filter(active=True).prefetch_related("secrets"):
        mine = lg.grants.filter(user=by, status="active", key_version=lg.key_version).exists()
        logins.append({
            "id": lg.id, "uid": str(lg.uid), "label": lg.label, "section": lg.section_key, "values": lg.values,
            "privileged": lg.privileged, "key_version": lg.key_version,
            "secret_fields": sorted(s.field_key for s in lg.secrets.all() if s.key_version == lg.key_version),
            "password_changed_at": _iso(lg.password_changed_at),
            "i_hold": mine,
            "can_reveal": reveal_allowed(by, lg),
            "holders": lg.grants.filter(status="active", key_version=lg.key_version).count(),
        })
    return {
        **list_rows(Asset.objects.filter(pk=a.pk), by)[0],
        "rows": rows,
        "template": category_json(a.category),
        "login_list": logins,
        "can_edit": access.can_edit(by, a),
        # Public keys a changed password must be sealed to (only for people who may edit).
        "recipients": recipients_json(a.committee_id) if access.can_edit(by, a) else [],
        "can_archive": access.can_archive(by, a),
        "created_at": _iso(a.created_at), "created_by": _who(a.created_by),
        "updated_at": _iso(a.updated_at), "updated_by": _who(a.updated_by),
        "archived_at": _iso(a.archived_at), "archived_by": _who(a.archived_by), "archive_reason": a.archive_reason,
    }


def recipients_json(committee_id) -> list[dict]:
    return [{"username": u.username, "full_name": u.full_name, "public_key": b64(u.public_key), "reason": why}
            for u, why in access.recipients(committee_id).values()]


def form_options(by) -> dict:
    """Everything the Add / Edit form needs: categories in scope with their templates, clients in scope,
    drop-down values, people, and the public keys each login must be sealed to."""
    sup = is_super(by)
    cats = [c for c in Category.objects.filter(active=True).select_related("default_committee")
            if sup or by.scope_all_categories or c.id in access._scope_ids(by)[1]]
    if sup or by.scope_all_clients:
        clients = Client.objects.filter(status="active")
    else:
        clients = by.scope_clients.filter(status="active")
    committees = {c.default_committee_id for c in cats}
    return {
        "categories": [category_json(c) for c in cats],
        "clients": [{"id": c.id, "code": c.code, "name": c.name} for c in clients.order_by("name")],
        "logimax": sup or bool(by.scope_logimax),
        "options": {ol.key: [v.value for v in ol.values.filter(active=True)] for ol in OptionList.objects.all()},
        "people": [{"username": u.username, "full_name": u.full_name}
                   for u in get_user_model().objects.filter(status="active").order_by("full_name")],
        "recipients": {str(cid or 0): recipients_json(cid) for cid in committees},
    }


def menu(by) -> dict:
    if not can(by, "assets.view"):
        return {"total": 0, "categories": []}
    vis = access.visible_assets(by)
    counts = dict(vis.values_list("category_id").annotate(n=Count("id")))
    cats = [c for c in Category.objects.filter(active=True) if (c.screen or {}).get("menu")]
    cats.sort(key=lambda c: (c.screen.get("order", 99), c.name))
    return {
        "total": sum(counts.values()),
        "can_add": can(by, "assets.edit"),
        "categories": [{"key": c.key, "label": c.screen.get("label") or c.name, "count": counts.get(c.id, 0)}
                       for c in cats],
    }
