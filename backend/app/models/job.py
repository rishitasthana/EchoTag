"""
EchoTag - Job document model and CRUD helpers.

MongoDB collection: jobs
All DB writes go through these helpers to keep routes and tasks clean.
"""
import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.database import get_database

COLLECTION = "jobs"


# -- Document shape --

def _new_job_doc(
    job_id: str,
    filename: str,
    original_path: str,
    file_hash: str | None = None,
    user_id: str | None = None,
) -> dict[str, Any]:
    return {
        "job_id": job_id,
        "filename": filename,
        "original_path": original_path,
        "file_hash": file_hash,
        "user_id": user_id,
        "upload_time": datetime.now(UTC),
        "status": "queued",
        "failed_stage": None,
        "error": None,
        "transcript": [],
        "chapters": [],
        "filler_timestamps": [],
        "dead_air_timestamps": [],
        "highlight_clip_path": None,
        "speaker_map": {},
        "language": None,
        "language_probability": None,
    }


# -- CRUD helpers --

async def create_job(filename: str, original_path: str) -> str:
    """Insert a new job document and return its job_id."""
    job_id = str(uuid.uuid4())
    doc = _new_job_doc(job_id, filename, original_path)
    db = get_database()
    await db[COLLECTION].insert_one(doc)
    return job_id


async def get_job(job_id: str) -> dict[str, Any] | None:
    """Fetch a job document by job_id. Returns None if not found."""
    db = get_database()
    doc = await db[COLLECTION].find_one({"job_id": job_id}, {"_id": 0})
    return doc


async def update_job_status(
    job_id: str,
    status: str,
    error: str | None = None,
    failed_stage: str | None = None,
) -> None:
    """Update status, error, and failing stage."""
    db = get_database()
    update: dict[str, Any] = {"status": status}
    if error is not None:
        update["error"] = error
    if failed_stage is not None:
        update["failed_stage"] = failed_stage
    await db[COLLECTION].update_one({"job_id": job_id}, {"$set": update})


async def update_job_speakers(job_id: str, old_speaker: str, new_speaker: str) -> bool:
    """Rename a speaker across all segments in the job transcript and update speaker_map."""
    db = get_database()
    job = await db[COLLECTION].find_one({"job_id": job_id}, {"_id": 0, "transcript": 1, "speaker_map": 1})
    if not job:
        return False
    transcript = job.get("transcript", [])
    speaker_map = job.get("speaker_map", {})
    speaker_map[old_speaker] = new_speaker

    updated_transcript = []
    for seg in transcript:
        s = dict(seg)
        if s.get("speaker") == old_speaker:
            s["speaker"] = new_speaker
        updated_transcript.append(s)

    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {"transcript": updated_transcript, "speaker_map": speaker_map}},
    )
    return True


async def find_job_by_hash(file_hash: str) -> dict[str, Any] | None:
    """Find an existing job by its SHA-256 audio hash."""
    if not file_hash:
        return None
    db = get_database()
    return await db[COLLECTION].find_one(
        {"file_hash": file_hash, "status": {"$in": ["done", "queued", "transcribing", "segmenting", "summarizing"]}},
        {"_id": 0},
    )


async def update_job_transcript(job_id: str, transcript: list[dict]) -> None:
    db = get_database()
    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {"transcript": transcript}},
    )


async def update_job_results(
    job_id: str,
    chapters: list[dict],
    filler_timestamps: list[float],
    dead_air_timestamps: list[dict],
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


async def update_job_language(job_id: str, language: str, language_probability: float) -> None:
    db = get_database()
    await db[COLLECTION].update_one(
        {"job_id": job_id},
        {"$set": {"language": language, "language_probability": language_probability}},
    )


async def list_jobs(user_id: str | None = None, skip: int = 0, limit: int = 50) -> list[dict[str, Any]]:
    """
    List jobs, newest first, enriched with accurate titles, duration,
    actual chapter counts, detected language, and real error/failure stages.
    If user_id is provided, only return jobs belonging to that user.
    """
    db = get_database()
    query: dict[str, Any] = {}
    if user_id:
        query = {"$or": [{"user_id": user_id}, {"user_id": None}]}

    projection = {
        "_id": 0,
        "job_id": 1,
        "filename": 1,
        "upload_time": 1,
        "status": 1,
        "error": 1,
        "failed_stage": 1,
        "chapters": 1,
        "transcript": 1,
        "file_hash": 1,
        "language": 1,
        "language_probability": 1,
        "user_id": 1,
    }
    cursor = db[COLLECTION].find(
        query, projection
    ).sort("upload_time", -1).skip(skip).limit(limit)

    raw_jobs = await cursor.to_list(length=limit)
    enriched = []
    for j in raw_jobs:
        chapters = j.get("chapters") or []
        transcript = j.get("transcript") or []
        duration = 0.0
        if transcript:
            duration = max(t.get("end", 0.0) for t in transcript)
        elif chapters:
            duration = max(c.get("end", 0.0) for c in chapters)

        # Derive title: first chapter title, or clean filename
        title = None
        if chapters and len(chapters) > 0 and chapters[0].get("title"):
            first_title = chapters[0]["title"].strip()
            if first_title:
                title = first_title[:55] + "..." if len(first_title) > 55 else first_title

        if not title:
            raw_name = j.get("filename") or "Audio Recording"
            clean_name = raw_name.rsplit(".", 1)[0].replace("_", " ").strip()
            title = clean_name or "Studio Recording"

        actions_count = sum(1 for c in chapters if c.get("summary"))

        enriched.append({
            "job_id": j["job_id"],
            "filename": j.get("filename", ""),
            "title": title,
            "upload_time": j.get("upload_time"),
            "status": j.get("status", "queued"),
            "error": j.get("error"),
            "failed_stage": j.get("failed_stage"),
            "chapters_count": len(chapters),
            "actions_count": actions_count,
            "duration": round(duration, 1),
            "file_hash": j.get("file_hash"),
            "language": j.get("language"),
            "language_probability": j.get("language_probability"),
            "user_id": j.get("user_id"),
        })

    return enriched


async def delete_job(job_id: str) -> bool:
    """Delete a job document. Returns True if a document was deleted."""
    db = get_database()
    result = await db[COLLECTION].delete_one({"job_id": job_id})
    return result.deleted_count > 0

