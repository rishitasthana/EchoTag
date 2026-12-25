"""
EchoTag — Logging Redaction Filters & Structured JSON Audit Trail.

Scrubs sensitive URL query parameters (`stream_token`, `token`, `share_token`,
`api_key`, `access_token`) from uvicorn access logs and application logs, and
provides `audit_log()` for single-line JSON security audit records.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

_QUERY_SECRET_RE = re.compile(
    r"([?&](?:stream_token|token|share_token|api_key|access_token)=)([^&\s\"']+)",
    re.IGNORECASE,
)

_SENSITIVE_FIELD_KEYS = {
    "password",
    "password_hash",
    "token",
    "access_token",
    "refresh_token",
    "stream_token",
    "csrf_token",
    "secret",
    "raw_key",
    "key_hash",
    "api_key",
    "totp_secret",
}

audit_logger = logging.getLogger("echotag.audit")


def redact_query_secrets(text: str) -> str:
    """Mask sensitive query parameter values in URL strings."""
    if not text:
        return text
    return _QUERY_SECRET_RE.sub(r"\1[REDACTED]", text)


class QueryStringRedactionFilter(logging.Filter):
    """Logging filter rewriting sensitive query params in `record.msg` and `record.args`."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_query_secrets(record.msg)
        if record.args:
            if isinstance(record.args, tuple):
                record.args = tuple(
                    redact_query_secrets(arg) if isinstance(arg, str) else arg
                    for arg in record.args
                )
            elif isinstance(record.args, dict):
                record.args = {
                    k: redact_query_secrets(v) if isinstance(v, str) else v
                    for k, v in record.args.items()
                }
        return True


def install_log_redaction() -> None:
    """Attach `QueryStringRedactionFilter` idempotently to uvicorn and root loggers."""
    flt = QueryStringRedactionFilter()
    for name in ("", "uvicorn", "uvicorn.access", "uvicorn.error", "fastapi", "echotag.audit"):
        logger = logging.getLogger(name)
        if not any(isinstance(f, QueryStringRedactionFilter) for f in logger.filters):
            logger.addFilter(flt)


def _scrub_audit_value(key: str, value: Any) -> Any:
    if key.lower() in _SENSITIVE_FIELD_KEYS:
        return "[REDACTED]"
    if isinstance(value, str):
        return redact_query_secrets(value)[:500]
    if isinstance(value, dict):
        return {str(k): _scrub_audit_value(str(k), v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_scrub_audit_value(key, item) for item in value[:20]]
    return value


def audit_log(
    event: str,
    *,
    user_id: str | None = None,
    ip: str | None = None,
    outcome: str = "success",
    detail: str | None = None,
    **fields: Any,
) -> str:
    """Emit a single-line structured JSON security audit record with automatic secret scrubbing."""
    record: dict[str, Any] = {
        "ts": datetime.now(UTC).isoformat(),
        "level": "AUDIT",
        "event": event,
        "outcome": outcome,
    }
    if user_id:
        record["user_id"] = str(user_id)
    if ip:
        record["ip"] = str(ip)
    if detail:
        record["detail"] = redact_query_secrets(str(detail))[:300]
    for key, val in fields.items():
        if val is not None:
            record[str(key)] = _scrub_audit_value(str(key), val)
    line = json.dumps(record, sort_keys=True, default=str)
    audit_logger.info(line)
    return line
