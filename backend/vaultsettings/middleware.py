"""Checks the office-IP and working-hours rules on every API call by a signed-in person (Design section 7).

Sign-in steps check the same rules in accounts.services, before a session exists. When a rule keeps a
signed-in person out (for example at closing time), their session ends here and the refusal is logged.
"""

from django.contrib.auth import logout
from django.http import JsonResponse

from common.errors import VaultError

from . import access

ALWAYS_OPEN = ("/api/v1/auth/csrf", "/api/v1/auth/logout", "/api/v1/auth/access")


class AccessRulesMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if (
            user is not None
            and user.is_authenticated
            and request.path.startswith("/api/")
            and not request.path.startswith(ALWAYS_OPEN)
        ):
            try:
                access.enforce(request, user, when="while signed in")
            except VaultError as e:
                logout(request)
                return JsonResponse({"error": str(e.detail), "reason": e.reason}, status=403)
        return self.get_response(request)
