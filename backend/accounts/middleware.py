"""Session rules for signed-in people: idle sign-out and a due password change (Design sections 8, 9A)."""

import time

from django.contrib.auth import logout
from django.http import JsonResponse

from audit.log import record
from vaultsettings import store

IDLE_MESSAGE = "You were signed out after {m} minutes without activity. Sign in again."


class IdleTimeoutMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            now = time.time()
            last = request.session.get("last_activity")
            idle = store.get("session.idle_minutes")
            if last is not None and now - float(last) > idle * 60:
                record("Signed out (idle)", actor=user, target=user.username, request=request)
                logout(request)
                if request.path.startswith("/api/"):
                    return JsonResponse(
                        {"error": IDLE_MESSAGE.format(m=idle), "reason": "idle"}, status=401
                    )
            else:
                request.session["last_activity"] = now
        return self.get_response(request)


PASSWORD_OPEN = (
    "/api/v1/auth/me",
    "/api/v1/auth/logout",
    "/api/v1/auth/password",
    "/api/v1/auth/csrf",
    "/api/v1/auth/access",
)


class PasswordChangeRequiredMiddleware:
    """After the Vault password's change date, the change comes before anything else (Design section 9A)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if (
            user is not None
            and user.is_authenticated
            and request.path.startswith("/api/")
            and not request.path.startswith(PASSWORD_OPEN)
        ):
            from .api import password_change_required

            if password_change_required(user):
                return JsonResponse(
                    {
                        "error": "Your Vault password is due for a change. Change it to go on.",
                        "reason": "password_expired",
                    },
                    status=403,
                )
        return self.get_response(request)
