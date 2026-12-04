"""Extra security headers on every API answer.

- Cache-Control: no-store, so no browser or proxy keeps a copy of Vault data (people, settings, audit, logins).
- Content-Security-Policy: the API only returns JSON and CSV, so nothing in an answer may run, load or be framed.
- Permissions-Policy: no camera, microphone, location or other browser features.

The React app's own CSP is set where the app is served (Nginx in UAT and production).
"""

API_HEADERS = {
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Resource-Policy": "same-origin",
}


class ApiSecurityHeadersMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            for name, value in API_HEADERS.items():
                response[name] = value
        return response
