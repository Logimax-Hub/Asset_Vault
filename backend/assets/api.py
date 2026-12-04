"""Assets API. Each view checks a permission; each object is checked against the person's scope as well.

An asset outside the person's scope answers 404, as if it did not exist.
"""

from rest_framework.response import Response

from common.errors import VaultError
from common.views import VaultAPIView
from policy import Allowed

from . import access, api_json, reveal, services
from .models import Asset, Login


def _asset(by, pk) -> Asset:
    a = access.visible_assets(by, include_archived=True).filter(pk=pk).select_related(
        "category", "client", "committee").first()
    if a is None:
        raise VaultError("Not found. It may be outside your scope, or it was removed.", 404)
    return a


class Assets(VaultAPIView):
    def get_permissions(self):
        return [Allowed("assets.edit" if self.request.method == "POST" else "assets.view")()]

    def get(self, request):
        archived = request.query_params.get("archived") == "1"
        qs = access.visible_assets(request.user, include_archived=archived)
        if archived:
            qs = qs.filter(status="archived")
        key = request.query_params.get("category")
        out = {}
        if key:
            from masters.models import Category
            from masters.templates import category_json

            c = Category.objects.filter(key=key).first()
            if c is None:
                raise VaultError("No such category.", 404)
            qs = qs.filter(category=c)
            out["category"] = category_json(c)
        out["assets"] = api_json.list_rows(qs, request.user)
        return Response(out)

    def post(self, request):
        a = services.create_asset(request.data, by=request.user, request=request)
        return Response(api_json.detail(a, request.user))


class AssetMenu(VaultAPIView):
    permission_classes = [Allowed("assets.view")]

    def get(self, request):
        return Response(api_json.menu(request.user))


class AssetFormOptions(VaultAPIView):
    permission_classes = [Allowed("assets.edit")]

    def get(self, request):
        return Response(api_json.form_options(request.user))


class AssetOne(VaultAPIView):
    def get_permissions(self):
        return [Allowed("assets.edit" if self.request.method == "POST" else "assets.view")()]

    def get(self, request, pk: int):
        return Response(api_json.detail(_asset(request.user, pk), request.user))

    def post(self, request, pk: int):
        a = services.update_asset(_asset(request.user, pk), request.data, by=request.user, request=request)
        return Response(api_json.detail(a, request.user))


class AssetArchive(VaultAPIView):
    permission_classes = [Allowed("assets.archive")]

    def post(self, request, pk: int):
        a = services.archive_asset(_asset(request.user, pk), (request.data or {}).get("reason"),
                                   by=request.user, request=request)
        return Response(api_json.detail(a, request.user))


class LoginReveal(VaultAPIView):
    permission_classes = [Allowed("secrets.reveal_own", "secrets.reveal_scope")]

    def post(self, request, pk: int):
        lg = Login.objects.filter(pk=pk).select_related("asset__category", "asset__client").first()
        if lg is None:
            raise VaultError("Not found. It may have been removed; reload the page.", 404)
        return Response(reveal.reveal(lg, request.data, by=request.user, request=request))


class Share(VaultAPIView):
    """Logins waiting for a sealed copy for a new Super admin or custodian (Super admin only)."""

    permission_classes = [Allowed("roles.manage")]

    def get(self, request):
        items, total = reveal.missing_copies(request.user)
        return Response({"items": items, "total": total})

    def post(self, request):
        return Response({"shared": reveal.share(request.data, by=request.user, request=request)})
