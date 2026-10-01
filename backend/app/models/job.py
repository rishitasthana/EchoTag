"""
EchoTag - Job document model and CRUD helpers.

MongoDB collection: jobs
All DB writes go through these helpers to keep routes and tasks clean.
"""
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.database import get_database

COLLECTION = "jobs"


# -- Document shape --

def _new_job_doc(job_id: str, filename: str, original_path: str) -> Dict[str, Any]:
    return {
        "job_id": job_id,
        "filename": filename,
        "original_path": original_path,
        "upload_time": datetime.now(timezone.utc),
        "status": "queued",
        "error": None,
        "transcript": [],
        "chapters": [],
        "filler_timestamps": [],
        "dead_air_timestamps": [],
        "highlight_clip_path": None,
    }


# -- CRUD helpers --

async def create_job(filename: str, original_path: str) -> str:
    """Insert a new job document and return its job_id."""
    job_id = str(uuid.uuid4())
    doc = _new_job_doc(job_id, filename, original_path)
    db = get_database()
    await db[COLLECTION].insert_one(doc)
    return job_id


async def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    """Fetch a job document by job_id. Returns None if not found."""
    db = get_database()
    doc = await db[COLLECTION].find_one({"job_id": job_id}, {"_id": 0})
    return doc


async def update_job_status(job_id: str, status: str, error: Optional[str] = None) -> None:
    """Update only the status (and optionally error) fields."""
    db = get_database()
    update: Dict[str, Any] = {"status": status}
    if error is not None:
        update["error"] = error
    await db[COLLECTION].update_one({"job_id": job_id}, {"$set": update})


async def update_job_transcript(job_id: str, transcript: List[Dict]) -> None:
    db = get_database()
    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {"transcript": transcript}},
    )


async def update_job_results(
    job_id: str,
    chapters: List[Dict],
    filler_timestamps: List[float],
    dead_air_timestamps: List[Dict],
) -> None:
    db = get_database()
    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {
            "chapters": chapters,
            "filler_timestamps": filler_timestamps,
            "dead_air_timestamps": dead_air_timestamps,
        }},
    )


async def update_highlight_path(job_id: str, path: str) -> None:
    db = get_database()
    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {"highlight_clip_path": path}},
    )


async def list_jobs(skip: int = 0, limit: int = 50) -> List[Dict[str, Any]]:
    """
    List all jobs, newest first, with lightweight fields only.
    Used by the job history page — excludes large transcript/chapter data.
    """
    db = get_database()
    projection = {
        "_id": 0,
        "job_id": 1,
        "filename": 1,
        "upload_time": 1,
        "status": 1,
        "error": 1,
    }
    cursor = db[COLLECTION].find(
        {}, projection
    ).sort("upload_time", -1).skip(skip).limit(limit)

    return await cursor.to_list(length=limit)


async def delete_job(job_id: str) -> bool:
    """Delete a job document. Returns True if a document was deleted."""
    db = get_database()
    result = await db[COLLECTION].delete_one({"job_id": job_id})
    return result.deleted_count > 0

