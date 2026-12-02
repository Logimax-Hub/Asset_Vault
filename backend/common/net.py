"""The client's IP address, as recorded in the audit log and used by the office-IP rule."""

from django.conf import settings


def client_ip(request) -> str | None:
    if request is None:
        return None
    hops = settings.VAULT_TRUSTED_PROXY_COUNT
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if hops and forwarded:
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return request.META.get("REMOTE_ADDR")
