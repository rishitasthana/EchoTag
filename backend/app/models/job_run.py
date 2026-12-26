"""
EchoTag — One record for each time a recording is processed, for the monitoring dashboard.
MongoDB collection: job_runs

Kept apart from the job document so that retries don't overwrite each other and the figures outlive a
deleted recording. No titles or transcript text are stored here, and records are deleted after 90 days.
"""
from __future__ import annotations

import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.database import get_database

COLLECTION = "job_runs"
KEEP_DAYS = 90


async def ensure_job_run_indexes() -> None:
    collection = get_database()[COLLECTION]
    await collection.create_index("started_at", expireAfterSeconds=KEEP_DAYS * 86400)
    await collection.create_index([("user_id", 1), ("started_at", -1)])
    await collection.create_index("run_id")


class RunTimer:
    """Measures how long each stage of one run takes. `stage()` ends the current stage and starts the next."""

    def __init__(self, job: dict[str, Any]) -> None:
        self.run_id = uuid.uuid4().hex
        self.job_id = job["job_id"]
        self.user_id = job.get("user_id")
        self.audio_seconds: float | None = None
        self.model: str | None = None
        self.is_finished = False
        self._stages: dict[str, float] = {}
        self._began = self._stage_began = time.monotonic()
        self._current: str | None = None

    def stage(self, name: str | None) -> None:
        now = time.monotonic()
        if self._current:
            self._stages[self._current] = self._stages.get(self._current, 0.0) + now - self._stage_began
        self._current, self._stage_began = name, now

    def started(self) -> dict[str, Any]:
        return {
            "run_id": self.run_id,
            "job_id": self.job_id,
            "user_id": self.user_id,
            "started_at": datetime.now(UTC),
            "status": "running",
        }

    def finished(self, error: str | None = None) -> dict[str, Any]:
        failed_stage = self._current if error else None
        self.is_finished = True
        self.stage(None)
        return {
            "status": "failed" if error else "done",
            "failed_stage": failed_stage,
            "error": error[:500] if error else None,
            "seconds": round(time.monotonic() - self._began, 2),
            "stages": {name: round(seconds, 2) for name, seconds in self._stages.items()},
            "audio_seconds": self.audio_seconds,
            "model": self.model,
        }


async def insert_run(doc: dict[str, Any]) -> None:
    await get_database()[COLLECTION].insert_one(doc)


async def finish_run(run_id: str, result: dict[str, Any]) -> None:
    await get_database()[COLLECTION].update_one({"run_id": run_id}, {"$set": result})


async def fail_interrupted_runs(except_job_ids: list[str] | None = None) -> None:
    """Close the runs that were cut off when the server or worker stopped."""
    await get_database()[COLLECTION].update_many(
        {"status": "running", "job_id": {"$nin": except_job_ids or []}},
        {"$set": {"status": "failed", "failed_stage": "interrupted", "error": "The server stopped while processing."}},
    )


async def list_runs(user_id: str | None, days: int, limit: int = 5000) -> list[dict[str, Any]]:
    """Newest first. `user_id=None` returns everyone's runs, so the caller must check for an administrator."""
    query: dict[str, Any] = {"started_at": {"$gte": datetime.now(UTC) - timedelta(days=days)}}
    if user_id:
        query["user_id"] = user_id
    return await get_database()[COLLECTION].find(query, {"_id": 0}).sort("started_at", -1).to_list(length=limit)
