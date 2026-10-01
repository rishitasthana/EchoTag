"""
EchoTag — Scheduled cleanup task.

Deletes job directories (uploaded + normalised audio) older than
settings.JOB_TTL_DAYS. Also removes the corresponding MongoDB documents.

Run with Celery Beat:
    celery -A app.worker.celery_app beat --loglevel=info

Or trigger manually:
    from app.worker.cleanup import cleanup_expired_jobs
    cleanup_expired_jobs.delay()
"""
from __future__ import annotations

import asyncio
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.worker.celery_app import celery_app
from app.core.config import settings
from app.core.database import get_database


def _run_async(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


async def _delete_expired():
    """Find and delete jobs older than JOB_TTL_DAYS."""
    db = get_database()
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.JOB_TTL_DAYS)

    cursor = db["jobs"].find(
        {"upload_time": {"$lt": cutoff}},
        {"job_id": 1, "_id": 0},
    )

    deleted_count = 0
    async for doc in cursor:
        job_id = doc["job_id"]
        job_dir = settings.UPLOAD_DIR / job_id

        # Remove files
        if job_dir.exists():
            shutil.rmtree(job_dir)

        # Remove MongoDB document
        await db["jobs"].delete_one({"job_id": job_id})
        deleted_count += 1

    return deleted_count


@celery_app.task(name="echotag.cleanup_expired_jobs")
def cleanup_expired_jobs() -> dict:
    """
    Periodic task: delete jobs older than JOB_TTL_DAYS.
    Scheduled via Celery Beat (see celery_app.py beat_schedule).
    """
    count = _run_async(_delete_expired())
    print(f"[cleanup] Deleted {count} expired job(s) (TTL={settings.JOB_TTL_DAYS} days).")
    return {"deleted": count}
