"""Removes secrets from log lines before they are written (Design section 12)."""

import logging
import re

_PATTERN = re.compile(
    r'(?i)("?(?:auth_key|password|passwd|secret|token|otp|code|enc_private_key|private_key|csrftoken|sessionid)"?\s*[:=]\s*)'
    r'("[^"]*"|\'[^\']*\'|[^\s,&}]+)'
)


class RedactSecretsFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:  # noqa: BLE001 - never let logging break a request
            return True
        cleaned = _PATTERN.sub(r"\1[redacted]", message)
        if cleaned != message:
            record.msg, record.args = cleaned, ()
        return True
