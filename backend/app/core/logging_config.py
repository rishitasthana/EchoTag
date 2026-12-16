"""
EchoTag — Logging Redaction Filters.

Scrubs sensitive URL query parameters (`stream_token`, `token`, `share_token`,
`api_key`, `access_token`) from uvicorn access logs and application logs so
credentials never leak to stdout or log files.
"""
from __future__ import annotations

import logging
import re

_QUERY_SECRET_RE = re.compile(
    r"([?&](?:stream_token|token|share_token|api_key|access_token)=)([^&\s\"']+)",
    re.IGNORECASE,
)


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
    for name in ("", "uvicorn", "uvicorn.access", "uvicorn.error", "fastapi"):
        logger = logging.getLogger(name)
        if not any(isinstance(f, QueryStringRedactionFilter) for f in logger.filters):
            logger.addFilter(flt)
