from rest_framework.response import Response

from common.views import VaultAPIView
from policy import Allowed

from .models import AuditEvent


class RecentEvents(VaultAPIView):
    permission_classes = [Allowed("audit.view")]

    def get(self, request):
        try:
            limit = max(1, min(int(request.query_params.get("limit", 50)), 200))
        except ValueError:
            limit = 50
        rows = AuditEvent.objects.all()[:limit]
        return Response(
            {
                "events": [
                    {
                        "id": e.id,
                        "at": e.at.isoformat(),
                        "who": e.actor_name,
                        "action": e.action,
                        "target": e.target,
                        "detail": e.detail,
                        "ip": e.ip,
                    }
                    for e in rows
                ]
            }
        )
