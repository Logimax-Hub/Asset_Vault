"""Alert emails. Messages carry names, dates and a Vault link only, never a secret.

People are chosen by permission (CR-1), not by role name, so the alerts follow the roles set on screen.
"""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import mail_admins, send_mail


def send_to(emails, subject: str, body: str) -> int:
    emails = sorted({e for e in emails if e})
    text = f"{body}\n\nOpen the Vault: {settings.VAULT_BASE_URL}\n"
    if emails:
        send_mail(f"[Asset Vault] {subject}", text, None, emails, fail_silently=True)
    else:
        mail_admins(subject, text, fail_silently=True)
    return len(emails)


def _people_with(actions) -> list:
    from policy import can_any

    return [u for u in get_user_model().objects.filter(status="active") if u.is_active and can_any(u, actions)]


def notify_actions(actions, subject: str, body: str) -> int:
    """Emails every active person whose role has any of `actions`. Returns how many were sent to."""
    return send_to((u.email for u in _people_with(actions)), subject, body)


def notify_admins(subject: str, body: str) -> int:
    return notify_actions(("people.manage",), subject, body)


def notify_admins_and_iso(subject: str, body: str) -> int:
    return notify_actions(("people.manage", "audit.view"), subject, body)


def notify_super_watchers(subject: str, body: str) -> int:
    """The second-person alert (Design section 11): the addresses in "Super admin alerts", plus every Super admin."""
    from policy.catalog import SUPER
    from vaultsettings import store

    supers = [u.email for u in get_user_model().objects.filter(role=SUPER, status="active") if u.is_active]
    return send_to([*store.get("alerts.super_admin_emails"), *supers], subject, body)


def notify_security(subject: str, body: str) -> int:
    """Access-rule events: admins and ISO, plus the Super admin alert addresses, in one email."""
    from policy.catalog import SUPER
    from vaultsettings import store

    people = [u.email for u in _people_with(("people.manage", "audit.view"))]
    supers = [u.email for u in get_user_model().objects.filter(role=SUPER, status="active") if u.is_active]
    return send_to([*people, *supers, *store.get("alerts.super_admin_emails")], subject, body)
