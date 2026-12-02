"""Masters API. Each master has its own permission (CR-1). Updates use POST, like the rest of the Vault API."""

from django.db.models import Count, Q
from django.http import HttpResponse
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from accounts.models import User
from common.errors import VaultError
from common.views import VaultAPIView
from policy import Allowed
from policy.roles import is_custodian_role
from vaultsettings.models import ReminderRule

from . import clients, services, templates
from .models import (
    ACCESS_TYPES,
    FIELD_TYPES,
    OWNER_CHOICES,
    Category,
    Client,
    ClientImport,
    Committee,
    OptionList,
    OptionValue,
    Team,
)
from .usage import client_asset_count


def _iso(dt):
    return dt.isoformat() if dt else None


def _get(model, **kw):
    obj = model.objects.filter(**kw).first()
    if obj is None:
        raise VaultError("Not found. It may have been removed; reload the page.", 404)
    return obj


def _user(username) -> User:
    u = User.objects.filter(username=str(username or "").lower()).first()
    if u is None:
        raise VaultError("Choose a person.")
    return u


class ClientsView(VaultAPIView):
    permission_classes = [Allowed("masters.clients")]


class CategoriesView(VaultAPIView):
    permission_classes = [Allowed("masters.categories")]


class CommitteesView(VaultAPIView):
    permission_classes = [Allowed("masters.committees")]


class TeamsView(VaultAPIView):
    permission_classes = [Allowed("masters.teams")]


# ---------- clients ----------


def _import_json(b: ClientImport, with_rows: bool) -> dict:
    out = {
        "id": b.id,
        "file_name": b.file_name,
        "uploaded_by": b.uploaded_by.full_name,
        "uploaded_at": _iso(b.uploaded_at),
        "status": b.status,
        "counts": {"new": b.added, "update": b.updated, "same": b.unchanged, "skip": b.skipped},
    }
    if with_rows:
        out["rows"] = [
            {"line": r.line, "code": r.code, "name": r.name, "status": r.status, "action": r.action,
             "reason": r.reason, "changes": r.changes}
            for r in b.rows.all()
        ]
        seen = {r.client_id for r in b.rows.all() if r.client_id}
        out["not_in_file"] = Client.objects.exclude(pk__in=seen).count()
    return out


class Clients(ClientsView):
    def get(self, request):
        return Response({
            "clients": [
                {"id": c.id, "code": c.code, "name": c.name, "status": c.status, "source": c.source,
                 "updated_at": _iso(c.updated_at), "assets": client_asset_count(c)}
                for c in Client.objects.all()
            ],
            "imports": [_import_json(b, False)
                        for b in ClientImport.objects.select_related("uploaded_by").filter(status="done")[:20]],
        })


class ClientImportUpload(ClientsView):
    parser_classes = [MultiPartParser, JSONParser]  # JSON too, so a wrong caller gets 401/403, not 415

    def post(self, request):
        f = request.FILES.get("file")
        if f is None:
            raise VaultError("Choose a file of up to 2 MB.")
        if f.size > clients.MAX_BYTES:
            raise VaultError("The file is over 2 MB.")
        batch = clients.preview(f.name or "upload", f.read(), by=request.user, request=request)
        return Response(_import_json(batch, True))


class ClientImportOne(ClientsView):
    def get(self, request, pk: int):
        return Response(_import_json(_get(ClientImport, pk=pk), True))


class ClientImportConfirm(ClientsView):
    def post(self, request, pk: int):
        return Response(_import_json(clients.confirm(pk, by=request.user, request=request), True))


class ClientImportCancel(ClientsView):
    def post(self, request, pk: int):
        clients.cancel(pk, by=request.user)
        return Response({"ok": True})


def _csv(text: str, name: str) -> HttpResponse:
    resp = HttpResponse("﻿" + text, content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="{name}"'
    resp["Cache-Control"] = "no-store"
    return resp


class ClientTemplate(ClientsView):
    def get(self, request):
        return _csv(clients.TEMPLATE_CSV, "vault-clients-template.csv")


class ClientExport(ClientsView):
    def get(self, request):
        from audit.log import record

        record("Clients exported", actor=request.user, target="client list", request=request)
        return _csv(clients.export_csv(), "vault-clients.csv")


# ---------- categories and templates ----------


def lookups() -> dict:
    return {
        "owner_types": [{"key": k, "label": v} for k, v in OWNER_CHOICES],
        "access_types": ACCESS_TYPES,
        "field_types": [{"key": k, "label": v} for k, v in FIELD_TYPES],
        "option_lists": [
            {"key": o.key, "name": o.name, "values": [v.value for v in o.values.all() if v.active]}
            for o in OptionList.objects.prefetch_related("values").all()
        ],
        "committees": [{"id": c.id, "name": c.name} for c in Committee.objects.filter(active=True)],
        "teams": [{"id": t.id, "name": t.name} for t in Team.objects.filter(active=True)],
        "reminder_rules": [{"id": r.id, "name": r.name, "is_default": r.is_default}
                           for r in ReminderRule.objects.all()],
    }


class Categories(CategoriesView):
    def get(self, request):
        cats = Category.objects.select_related("default_committee", "reminder_rule").all()
        return Response({"categories": [templates.category_json(c, full=False) for c in cats], **lookups()})

    def post(self, request):
        c = templates.create_category(request.data, by=request.user, request=request)
        return Response(templates.category_json(c))


class CategoryOne(CategoriesView):
    def get(self, request, key: str):
        return Response({**templates.category_json(_get(Category, key=key)), "lookups": lookups()})

    def post(self, request, key: str):
        c = templates.save_template(_get(Category, key=key), request.data, by=request.user, request=request)
        return Response({**templates.category_json(c), "lookups": lookups()})


class CategoryScreen(CategoriesView):
    def post(self, request, key: str):
        c = templates.save_screen(_get(Category, key=key), request.data, by=request.user, request=request)
        return Response({**templates.category_json(c), "lookups": lookups()})


class CategoryActive(CategoriesView):
    def post(self, request, key: str):
        c = templates.set_active(_get(Category, key=key), request.data.get("active") is True,
                                 by=request.user, request=request)
        return Response(templates.category_json(c, full=False))


# ---------- committees ----------


def committees_payload() -> dict:
    rows = []
    for c in Committee.objects.prefetch_related("members__user", "categories").all():
        rows.append({
            "id": c.id, "name": c.name, "scope_note": c.scope_note, "active": c.active,
            "categories": [x.name for x in c.categories.all()],
            "members": [
                {"username": m.user.username, "full_name": m.user.full_name,
                 "nda_signed_on": m.nda_signed_on.isoformat() if m.nda_signed_on else None,
                 "active": m.user.is_active}
                for m in sorted(c.members.all(), key=lambda m: m.user.full_name)
            ],
        })
    candidates = [
        {"username": u.username, "full_name": u.full_name}
        for u in User.objects.filter(status="active").annotate(n=Count("teams")).filter(n=0)
        if u.is_active and is_custodian_role(u.role)
    ]
    return {"committees": rows, "candidates": candidates, "min_members": services.MIN_COMMITTEE}


class Committees(CommitteesView):
    def get(self, request):
        return Response(committees_payload())

    def post(self, request):
        services.save_committee(request.data, pk=None, by=request.user, request=request)
        return Response(committees_payload())


class CommitteeOne(CommitteesView):
    def post(self, request, pk: int):
        services.save_committee(request.data, pk=pk, by=request.user, request=request)
        return Response(committees_payload())


class CommitteeMembers(CommitteesView):
    def post(self, request, pk: int):
        services.add_member(_get(Committee, pk=pk), _user(request.data.get("username")),
                            by=request.user, request=request)
        return Response(committees_payload())


class CommitteeMemberRemove(CommitteesView):
    def post(self, request, pk: int, username: str):
        services.remove_member(_get(Committee, pk=pk), _user(username), by=request.user, request=request)
        return Response(committees_payload())


class CommitteeMemberNda(CommitteesView):
    def post(self, request, pk: int, username: str):
        services.record_nda(_get(Committee, pk=pk), _user(username), request.data.get("signed_on"),
                            by=request.user, request=request)
        return Response(committees_payload())


# ---------- teams ----------


def teams_payload() -> dict:
    return {"teams": [
        {"id": t.id, "name": t.name, "description": t.description, "active": t.active,
         "members": [{"username": u.username, "full_name": u.full_name, "active": u.is_active}
                     for u in t.members.all().order_by("full_name")],
         "default_logins": [f"{d.category.name} · {d.label}" for d in t.default_logins.select_related("category")]}
        for t in Team.objects.prefetch_related("members").all()
    ]}


class Teams(TeamsView):
    def get(self, request):
        return Response(teams_payload())

    def post(self, request):
        services.save_team(request.data, pk=None, by=request.user, request=request)
        return Response(teams_payload())


class TeamOne(TeamsView):
    def post(self, request, pk: int):
        services.save_team(request.data, pk=pk, by=request.user, request=request)
        return Response(teams_payload())


# ---------- option lists ----------


def options_payload() -> dict:
    used = {}
    from .models import TemplateField

    for row in TemplateField.objects.filter(option_list__isnull=False).values("option_list_id").annotate(
        n=Count("id", filter=Q(active=True))
    ):
        used[row["option_list_id"]] = row["n"]
    return {"lists": [
        {"key": o.key, "name": o.name, "used_by_fields": used.get(o.id, 0),
         "values": [{"id": v.id, "value": v.value, "active": v.active} for v in o.values.all()]}
        for o in OptionList.objects.prefetch_related("values").all()
    ]}


class Options(TeamsView):
    def get(self, request):
        return Response(options_payload())

    def post(self, request):
        services.add_list(request.data, by=request.user, request=request)
        return Response(options_payload())


class OptionValues(TeamsView):
    def post(self, request, key: str):
        services.add_value(_get(OptionList, key=key), request.data, by=request.user, request=request)
        return Response(options_payload())


class OptionValueOne(TeamsView):
    def post(self, request, pk: int):
        services.change_value(_get(OptionValue, pk=pk), request.data, by=request.user, request=request)
        return Response(options_payload())



