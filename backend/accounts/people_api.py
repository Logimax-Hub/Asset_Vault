"""People API. Who may look and who may change comes from the role's permissions (CR-1)."""

from rest_framework.response import Response

from common.errors import VaultError
from common.views import VaultAPIView
from policy import Allowed
from policy import roles as roles_lib

from . import people
from .models import User


def _get(username: str) -> User:
    u = (
        User.objects.prefetch_related("teams", "committee_seats__committee", "scope_clients", "scope_categories")
        .filter(username=str(username or "").lower())
        .first()
    )
    if u is None:
        raise VaultError("No such person.", 404)
    return u


class People(VaultAPIView):
    def get_permissions(self):
        return [Allowed("people.manage" if self.request.method == "POST" else "people.view")()]

    def get(self, request):
        rows = User.objects.prefetch_related("teams", "committee_seats__committee").order_by("full_name")
        labels = roles_lib.names()
        return Response({"people": [people.user_row(u, labels) for u in rows]})

    def post(self, request):
        u = people.create_user(request.data, by=request.user, request=request)
        return Response(people.user_detail(_get(u.username)))


class PeopleOptions(VaultAPIView):
    permission_classes = [Allowed("people.manage")]

    def get(self, request):
        return Response(people.form_options(request.user))


class Person(VaultAPIView):
    def get_permissions(self):
        return [Allowed("people.manage" if self.request.method == "POST" else "people.view")()]

    def get(self, request, username: str):
        return Response(people.user_detail(_get(username)))

    def post(self, request, username: str):
        people.update_user(_get(username), request.data, by=request.user, request=request)
        return Response(people.user_detail(_get(username)))


class PersonInvite(VaultAPIView):
    permission_classes = [Allowed("people.manage")]

    def post(self, request, username: str):
        people.resend_invite(_get(username), by=request.user, request=request)
        return Response(people.user_detail(_get(username)))


class PersonUnlock(VaultAPIView):
    permission_classes = [Allowed("people.manage")]

    def post(self, request, username: str):
        people.unlock(_get(username), by=request.user, request=request)
        return Response(people.user_detail(_get(username)))


class PersonDeactivate(VaultAPIView):
    permission_classes = [Allowed("people.deactivate")]

    def post(self, request, username: str):
        warnings = people.mark_inactive(
            _get(username), str(request.data.get("reason") or ""), by=request.user, request=request
        )
        return Response({**people.user_detail(_get(username)), "warnings": warnings})
