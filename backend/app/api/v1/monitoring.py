"""
EchoTag — Monitoring dashboard.

  GET /api/v1/monitoring — processing times and failures, and server health for administrators

Everyone sees the figures of their own recordings. An administrator (`python -m scripts.set_admin <email>`)
also sees the server's health and can switch to figures for all users.
"""
from __future__ import annotations

import asyncio
import shutil
import time
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.api.v1.auth import require_current_user
from app.core.config import settings
from app.core.database import get_database
from app.core.request_metrics import STARTED_AT, percentile, summarize_requests
from app.models.job_run import list_runs

router = APIRouter(tags=["monitoring"])

ACTIVE_STATUSES = ["queued", "processing", "transcribing", "segmenting", "summarizing"]


class Totals(BaseModel):
    runs: int
    done: int
    failed: int
    running: int
    success_rate: float | None  # of the runs that ended
    audio_seconds: float
    median_seconds: float | None
    p95_seconds: float | None
    speed: float | None  # seconds of audio processed per second


class StageTime(BaseModel):
    stage: str
    median_seconds: float
    share: float  # of all processing time


class Day(BaseModel):
    date: str
    done: int
    failed: int


class Failure(BaseModel):
    job_id: str
    title: str | None  # None when the recording is someone else's or was deleted
    stage: str | None
    error: str | None
    at: datetime


class ActiveJob(BaseModel):
    job_id: str
    title: str | None
    status: str
    progress: float | None


class Check(BaseModel):
    name: str
    status: Literal["ok", "warning", "down", "off"]
    detail: str


class Server(BaseModel):
    checks: list[Check]
    uptime_seconds: float
    cpu_percent: float | None
    memory_used: int | None
    memory_total: int | None
    process_memory: int | None
    disk_used: int
    disk_total: int
    requests: dict[str, Any]  # app/core/request_metrics.py


class Monitoring(BaseModel):
    is_admin: bool
    scope: Literal["mine", "all"]
    days: int
    totals: Totals
    stages: list[StageTime]
    daily: list[Day]
    failures: list[Failure]
    active: list[ActiveJob]
    server: Server | None


def _totals(runs: list[dict]) -> Totals:
    done = [r for r in runs if r["status"] == "done"]
    failed = sum(r["status"] == "failed" for r in runs)
    seconds = [r["seconds"] for r in done]
    audio = sum(r.get("audio_seconds") or 0.0 for r in done)
    ended = len(done) + failed
    return Totals(
        runs=len(runs),
        done=len(done),
        failed=failed,
        running=len(runs) - ended,
        success_rate=len(done) / ended if ended else None,
        audio_seconds=audio,
        median_seconds=percentile(seconds, 0.5),
        p95_seconds=percentile(seconds, 0.95),
        speed=audio / sum(seconds) if seconds and sum(seconds) > 0 else None,
    )


def _stages(runs: list[dict]) -> list[StageTime]:
    times: dict[str, list[float]] = defaultdict(list)
    for run in runs:
        if run["status"] == "done":
            for stage, seconds in (run.get("stages") or {}).items():
                times[stage].append(seconds)
    total = sum(sum(values) for values in times.values())
    return [
        StageTime(stage=stage, median_seconds=percentile(values, 0.5), share=sum(values) / total if total else 0.0)
        for stage, values in times.items()
    ]


def _daily(runs: list[dict], days: int, offset: timedelta) -> list[Day]:
    """One entry per calendar day in the viewer's time zone, including the days without recordings."""
    counts: dict[str, Counter] = defaultdict(Counter)
    for run in runs:
        counts[(run["started_at"] + offset).date().isoformat()][run["status"]] += 1
    today = (datetime.now(UTC) + offset).date()
    dates = [(today - timedelta(days=back)).isoformat() for back in range(days - 1, -1, -1)]
    return [Day(date=d, done=counts[d]["done"], failed=counts[d]["failed"]) for d in dates]


# ── Server health ─────────────────────────────────────────────────────────────

def _queue_check() -> Check:
    """Redis and the Celery workers are optional: without Redis the server processes recordings itself."""
    import redis

    from app.worker.celery_app import celery_app

    client = redis.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5, socket_timeout=1.0)
    try:
        client.ping()
    except redis.RedisError:
        return Check(name="Queue", status="off", detail="Redis is not running, so the server processes recordings itself.")
    finally:
        client.close()
    workers = len(celery_app.control.ping(timeout=0.5) or [])
    if not workers:
        return Check(name="Queue", status="down", detail="Redis is running without a worker, so new recordings wait.")
    return Check(name="Queue", status="ok", detail=f"{workers} worker{'' if workers == 1 else 's'} connected.")


async def _database_check() -> Check:
    began = time.perf_counter()
    await get_database().command("ping")
    milliseconds = (time.perf_counter() - began) * 1000
    return Check(
        name="Database",
        status="ok" if milliseconds < 200 else "warning",
        detail=f"MongoDB answered in {milliseconds:.0f} ms.",
    )


def _usage_check(name: str, used: int, total: int) -> Check:
    share = used / total if total else 0.0
    free_gb = (total - used) / 1024**3
    return Check(name=name, status="ok" if share < 0.9 else "warning", detail=f"{share:.0%} used, {free_gb:.1f} GB free.")


def _system() -> dict[str, Any]:
    disk = shutil.disk_usage(settings.UPLOAD_DIR)
    figures: dict[str, Any] = {
        "disk_used": disk.used, "disk_total": disk.total,
        "cpu_percent": None, "memory_used": None, "memory_total": None, "process_memory": None,
    }
    try:
        import psutil
    except ImportError:
        return figures
    memory = psutil.virtual_memory()
    figures.update(
        cpu_percent=psutil.cpu_percent(interval=0.2),
        memory_used=memory.total - memory.available,
        memory_total=memory.total,
        process_memory=psutil.Process().memory_info().rss,
    )
    return figures


async def _server() -> Server:
    figures, queue, database = await asyncio.gather(
        asyncio.to_thread(_system), asyncio.to_thread(_queue_check), _database_check()
    )
    checks = [database, queue, _usage_check("Disk", figures["disk_used"], figures["disk_total"])]
    if figures["memory_total"]:
        checks.append(_usage_check("Memory", figures["memory_used"], figures["memory_total"]))
    return Server(
        checks=checks, uptime_seconds=time.time() - STARTED_AT, requests=summarize_requests(), **figures
    )


@router.get("/monitoring", response_model=Monitoring)
async def get_monitoring(
    days: int = Query(7, ge=1, le=90),
    scope: Literal["mine", "all"] = "mine",
    tz_offset: int = Query(0, ge=-840, le=840, description="Minutes ahead of UTC"),
    user: dict = Depends(require_current_user),  # noqa: B008
) -> Monitoring:
    """Processing times and failures for the user's recordings, plus server health for administrators."""
    is_admin = user.get("is_admin") is True
    if scope == "all" and not is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can see figures for all users.")

    user_id = user["user_id"]
    runs = await list_runs(user_id if scope == "mine" else None, days)
    failed = [r for r in runs if r["status"] == "failed"][:10]
    jobs = get_database()["jobs"]
    fields = {"_id": 0, "job_id": 1, "title": 1, "filename": 1, "user_id": 1, "status": 1, "transcription_progress": 1}
    named = await jobs.find(
        {"job_id": {"$in": [r["job_id"] for r in failed]}, "user_id": user_id}, fields
    ).to_list(length=None)
    titles = {j["job_id"]: j.get("title") or j.get("filename") for j in named}
    active = await jobs.find(
        {"status": {"$in": ACTIVE_STATUSES}, **({"user_id": user_id} if scope == "mine" else {})}, fields
    ).sort("upload_time", 1).to_list(length=20)

    return Monitoring(
        is_admin=is_admin,
        scope=scope,
        days=days,
        totals=_totals(runs),
        stages=_stages(runs),
        daily=_daily(runs, days, timedelta(minutes=tz_offset)),
        failures=[
            Failure(job_id=r["job_id"], title=titles.get(r["job_id"]), stage=r.get("failed_stage"),
                    error=r.get("error") if r["user_id"] == user_id else None, at=r["started_at"].replace(tzinfo=UTC))
            for r in failed
        ],
        active=[
            ActiveJob(
                job_id=j["job_id"],
                title=(j.get("title") or j.get("filename")) if j.get("user_id") == user_id else None,
                status=j["status"],
                progress=j.get("transcription_progress") if j["status"] == "transcribing" else None,
            )
            for j in active
        ],
        server=await _server() if is_admin else None,
    )
