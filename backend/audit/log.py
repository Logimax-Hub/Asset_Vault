"""Write and check audit events. Never pass a secret value as target or detail."""

from django.db import transaction
from django.utils import timezone

from common.net import client_ip

from .models import AuditEvent

GENESIS = "0" * 64


def record(
    action: str, *, actor=None, actor_name: str = "", target: str = "", detail: str = "", request=None
) -> AuditEvent:
    with transaction.atomic():
        last = AuditEvent.objects.select_for_update().order_by("-id").first()
        event = AuditEvent(
            at=timezone.now(),
            actor=actor if getattr(actor, "pk", None) else None,
            actor_name=(actor_name or (actor.username if getattr(actor, "pk", None) else ""))[:150],
            action=action[:80],
            target=target[:255],
            detail=detail[:500],
            ip=client_ip(request),
            prev_hash=last.hash if last else GENESIS,
        )
        event.hash = event.compute_hash()
        event.save()
        return event


def verify_chain() -> tuple[bool, int | None]:
    """Returns (ok, id of the first broken row)."""
    prev = GENESIS
    for event in AuditEvent.objects.order_by("id").iterator():
        if event.prev_hash != prev or event.compute_hash() != event.hash:
            return False, event.id
        prev = event.hash
    return True, None
