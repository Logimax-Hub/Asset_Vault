"""One error shape for the whole API: {"error": "<message a person can read>"}."""

from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_handler


class VaultError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "The request could not be completed."

    def __init__(self, message: str, code: int = 400, reason: str | None = None):
        super().__init__(message)
        self.status_code = code
        self.reason = reason  # a short machine word the app reacts to, e.g. "network", "hours"


def exception_handler(exc, context):
    response = drf_handler(exc, context)
    if response is None:
        return None
    detail = response.data.get("detail") if isinstance(response.data, dict) else None
    if detail is None:
        detail = exc.detail if isinstance(exc, APIException) else "The request could not be completed."
    if isinstance(detail, (list, dict)):
        detail = "Some fields are missing or wrong."
    body = {"error": str(detail)}
    if getattr(exc, "reason", None):
        body["reason"] = exc.reason
    return Response(body, status=response.status_code)
