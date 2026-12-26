"""
EchoTag — Response times and errors of recent API requests, kept in memory.

Only the route pattern is kept (`/api/v1/jobs/{job_id}/ask`), never the address with its ids and tokens.
The figures start again when the server restarts, and each server process counts its own.
"""
from __future__ import annotations

import math
import time
from collections import defaultdict, deque

_WINDOW_S = 3600
_recent: deque[tuple[float, str, int, float]] = deque(maxlen=20000)
STARTED_AT = time.time()


def record_request(route: str, status_code: int, milliseconds: float) -> None:
    _recent.append((time.time(), route, status_code, milliseconds))


def percentile(values: list[float], share: float) -> float | None:
    """Nearest-rank percentile, for example share=0.95 for the 95th."""
    if not values:
        return None
    return sorted(values)[max(0, math.ceil(round(share * len(values), 6)) - 1)]


def summarize_requests() -> dict:
    """Figures for the last hour. `milliseconds` runs until the response starts, so downloads aren't counted in full."""
    since = time.time() - _WINDOW_S
    rows = [row for row in list(_recent) if row[0] >= since]
    by_route: dict[str, list[float]] = defaultdict(list)
    for _, route, _, milliseconds in rows:
        by_route[route].append(milliseconds)
    slowest = sorted(by_route.items(), key=lambda item: percentile(item[1], 0.95) or 0.0, reverse=True)[:5]
    times = [row[3] for row in rows]
    return {
        "count": len(rows),
        "server_errors": sum(1 for row in rows if row[2] >= 500),
        "median_ms": percentile(times, 0.5),
        "p95_ms": percentile(times, 0.95),
        "slowest": [
            {"route": route, "count": len(values), "p95_ms": percentile(values, 0.95)} for route, values in slowest
        ],
    }
