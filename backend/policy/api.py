"""Roles & permissions API (CR-1). Super admin only: the action `roles.manage` is never a tick box."""

from rest_framework.response import Response

from common.errors import VaultError
from common.views import VaultAPIView

from . import Allowed, roles
from .models import Role


def _get(key: str) -> Role:
    r = Role.objects.filter(key=key).first()
    if r is None:
        raise VaultError("Not found. It may have been removed; reload the page.", 404)
    return r


class RolesView(VaultAPIView):
    permission_classes = [Allowed("roles.manage")]


class Roles(RolesView):
    def get(self, request):
        return Response(roles.payload())

    def post(self, request):
        roles.create_role(request.data, by=request.user, request=request)
        return Response(roles.payload())


class RoleOne(RolesView):
    def post(self, request, key: str):
        roles.update_role(_get(key), request.data, by=request.user, request=request)
        return Response(roles.payload())


class RoleRemove(RolesView):
    def post(self, request, key: str):
        roles.remove_role(_get(key), by=request.user, request=request)
        return Response(roles.payload())
