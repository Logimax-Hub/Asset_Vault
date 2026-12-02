"""Base API view.

DRF only checks CSRF for signed-in users. The Vault checks it on every POST, including the
sign-in steps, so a page on another site can never drive the sign-in flow.
"""

from rest_framework.authentication import SessionAuthentication
from rest_framework.views import APIView


class VaultAPIView(APIView):
    def initial(self, request, *args, **kwargs):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            SessionAuthentication().enforce_csrf(request)
        super().initial(request, *args, **kwargs)
