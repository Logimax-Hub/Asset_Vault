from rest_framework.authentication import SessionAuthentication


class VaultSessionAuthentication(SessionAuthentication):
    """Server-side sessions (Design section 8). Answers 401 (not 403) when nobody is signed in."""

    def authenticate_header(self, request):
        return 'Session realm="vault"'
