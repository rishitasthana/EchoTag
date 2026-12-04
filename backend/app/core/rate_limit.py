"""
EchoTag — Lightweight per-user sliding-window rate limiter.
Zero heavy dependencies; safe for single-process FastAPI and unit tests.
"""
from __future__ import annotations

import math
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, status

_lock = threading.Lock()
_buckets: dict[str, deque[float]] = defaultdict(deque)


def check_rate_limit(key: str, max_requests: int, window_seconds: int = 60) -> None:
    """
    Record a request for `key` and raise HTTP 429 if it exceeds `max_requests`
    within the rolling `window_seconds`.
    """
    now = time.monotonic()
    cutoff = now - window_seconds
    with _lock:
        dq = _buckets[key]
        while dq and dq[0] < cutoff:
            dq.popleft()
        if len(dq) >= max_requests:
            retry_after = max(1, math.ceil((dq[0] + window_seconds) - now))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Rate limit exceeded ({max_requests} requests per {window_seconds}s). Please wait before retrying.",
                headers={"Retry-After": str(retry_after)},
            )
        dq.append(now)


def reset_rate_limits() -> None:
    """Clear all buckets (primarily for test isolation)."""
    with _lock:
        _buckets.clear()
