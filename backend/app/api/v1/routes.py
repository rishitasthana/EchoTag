"""
EchoTag — API routes (v1).

Endpoints:
  POST   /api/v1/upload           — Accept audio file, hash & deduplicate, queue processing job
  GET    /api/v1/status/{id}      — Poll job status
  GET    /api/v1/results/{id}     — Fetch complete results (only when done)
  GET    /api/v1/audio/{id}       — Stream original audio file to the player
  GET    /api/v1/jobs             — Rich job list with titles, duration, real chapter counts
  DELETE /api/v1/jobs/{id}        — Delete job and its uploaded files
  POST   /api/v1/jobs/{id}/retry  — Retry a failed job
  POST   /api/v1/jobs/{id}/ask    — Semantic Q&A over transcript with timestamp citations
  GET    /api/v1/search           — Global cross-recording semantic search
  PUT    /api/v1/chapters/{id}    — Update chapter titles and summaries
  PUT    /api/v1/jobs/{id}/transcript — Update edited transcript segments
  PUT    /api/v1/jobs/{id}/speakers   — Rename speakers across transcript
"""
from __future__ import annotations

import asyncio
import json
import mimetypes
import shutil
import threading
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from pipeline.qa_engine import ask_recording, search_all_recordings

from app.api.v1.auth import get_current_user
from app.api.v1.auth import router as auth_router
from app.api.v1.exports import router as export_router
from app.api.v1.schemas import (
    AskQuestionRequest,
    AskQuestionResponse,
    ImportUrlRequest,
    JobListResponse,
    JobResult,
    RenameSpeakerRequest,
    SemanticSearchResponse,
    SemanticSearchResult,
    StatusResponse,
    UpdateChaptersRequest,
    UpdateTranscriptRequest,
    UploadResponse,
)
from app.core.config import settings
from app.core.database import get_database
from app.core.storage import get_audio_path, save_remote_url, save_upload
from app.models.job import (
    delete_job,
    find_job_by_hash,
    get_job,
    list_jobs,
    update_job_speakers,
    update_job_status,
)
from app.worker.tasks import process_audio_task

router = APIRouter()
router.include_router(export_router)
router.include_router(auth_router)

_ALLOWED_MIME_PREFIXES = ("audio/", "video/")  # video/* covers .m4a on many systems


def _dispatch_task(job_id: str) -> None:
    """Dispatch processing task via Celery if available, falling back to background thread."""
    def _run_in_thread():
        try:
            process_audio_task(job_id)
        except Exception as thread_exc:  # noqa: BLE001
            print(f"[routes] Background thread task failed: {thread_exc}")

    try:
        from app.worker.celery_app import celery_app
        with celery_app.connection_for_write(timeout=1.0) as conn:
            conn.connect()
        process_audio_task.delay(job_id)
    except Exception as exc:  # noqa: BLE001
        print(f"[routes] Celery unavailable ({exc}), running task in background thread.")
        threading.Thread(target=_run_in_thread, daemon=True).start()


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_audio(
    file: UploadFile = File(...),  # noqa: B008
    force: bool = Query(False),
    current_user: dict | None = Depends(get_current_user),  # noqa: B008
) -> UploadResponse:
    """
    Accept an audio file upload, validate size, check for duplicates via SHA-256 hash,
    create job doc, and dispatch processing task.
    """
    # ── 1. MIME type guard ────────────────────────────────────────────────────
    content_type = file.content_type or ""
    if not any(content_type.startswith(p) for p in _ALLOWED_MIME_PREFIXES):
        guessed, _ = mimetypes.guess_type(file.filename or "")
        if guessed is None or not any(guessed.startswith(p) for p in _ALLOWED_MIME_PREFIXES):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Uploaded file does not appear to be an audio file.",
            )

    # ── 2. Create job ID & Persist file ───────────────────────────────────────
    job_id = __import__("uuid").uuid4().__str__()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    saved_path, file_hash = await save_upload(file, job_id, max_bytes=max_bytes)
    original_filename = saved_path.name

    # ── 3. Duplicate detection ────────────────────────────────────────────────
    if not force:
        existing = await find_job_by_hash(file_hash)
        if existing:
            # Clean up the newly created temp directory since we will reuse existing job
            temp_dir = settings.UPLOAD_DIR / job_id
            if temp_dir.exists():
                shutil.rmtree(temp_dir, ignore_errors=True)
            return UploadResponse(
                job_id=existing["job_id"],
                message=f"Duplicate detected: matching recording '{existing.get('filename')}' was already processed.",
            )

    # ── 4. Insert job document ────────────────────────────────────────────────
    user_id = current_user.get("user_id") if current_user else None
    db = get_database()
    await db["jobs"].insert_one({
        "job_id": job_id,
        "filename": file.filename or original_filename,
        "original_path": original_filename,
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
    })

    # ── 5. Dispatch task ──────────────────────────────────────────────────────
    _dispatch_task(job_id)
    return UploadResponse(job_id=job_id)


@router.post("/import-url", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def import_url_audio(
    payload: ImportUrlRequest,
    current_user: dict | None = Depends(get_current_user),  # noqa: B008
) -> UploadResponse:
    """
    Download audio from remote YouTube, podcast, or direct web stream URL,
    register job, and trigger processing pipeline.
    """
    job_id = __import__("uuid").uuid4().__str__()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    saved_path, file_hash, derived_title = await save_remote_url(payload.url, job_id, max_bytes=max_bytes)
    original_filename = saved_path.name

    if not payload.force:
        existing = await find_job_by_hash(file_hash)
        if existing:
            temp_dir = settings.UPLOAD_DIR / job_id
            if temp_dir.exists():
                shutil.rmtree(temp_dir, ignore_errors=True)
            return UploadResponse(
                job_id=existing["job_id"],
                message=f"Duplicate detected: matching recording '{existing.get('filename')}' was already processed.",
            )

    user_id = current_user.get("user_id") if current_user else None
    db = get_database()
    await db["jobs"].insert_one({
        "job_id": job_id,
        "filename": derived_title,
        "original_path": original_filename,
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
    })

    _dispatch_task(job_id)
    return UploadResponse(job_id=job_id, message=f"Imported '{derived_title}' and queued for processing.")


@router.get("/jobs/{job_id}/events")
async def job_events(job_id: str):
    """
    Stream real-time status and stage updates using Server-Sent Events (SSE).
    Replaces client polling with instant push notifications.
    """
    async def event_generator():
        for _ in range(1200):  # up to 10 minutes at 0.5s ticks
            job = await get_job(job_id)
            if not job:
                yield f"data: {json.dumps({'status': 'not_found', 'message': 'Job not found'})}\n\n"
                break

            current_status = job.get("status", "queued")
            failed_stage = job.get("failed_stage")
            error = job.get("error")

            payload = {
                "job_id": job_id,
                "status": current_status,
                "failed_stage": failed_stage,
                "error": error,
                "filename": job.get("filename"),
                "language": job.get("language"),
                "language_probability": job.get("language_probability"),
                "chapters_count": len(job.get("chapters", [])),
                "transcript_count": len(job.get("transcript", [])),
            }
            yield f"data: {json.dumps(payload)}\n\n"

            if current_status in ("done", "failed"):
                break
            await asyncio.sleep(0.5)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/status/{job_id}", response_model=StatusResponse)
async def get_status(job_id: str) -> StatusResponse:
    """Return current processing status for a job."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return StatusResponse(job_id=job_id, status=job["status"], error=job.get("error"))


@router.get("/results/{job_id}", response_model=JobResult)
async def get_results(job_id: str) -> JobResult:
    """Return full job document."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return JobResult(**job)


@router.get("/audio/{job_id}")
async def stream_audio(job_id: str):
    """Stream original audio file back to browser player."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    audio_path = get_audio_path(job_id, job["original_path"])
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found on server.")

    media_type, _ = mimetypes.guess_type(str(audio_path))
    return FileResponse(
        path=str(audio_path),
        media_type=media_type or "audio/mpeg",
        filename=job["filename"],
    )


@router.get("/jobs", response_model=JobListResponse)
async def get_recent_jobs(
    limit: int = 50,
    all_users: bool = Query(False),
    current_user: dict | None = Depends(get_current_user),  # noqa: B008
) -> JobListResponse:
    """Retrieve recent processing jobs with accurate titles, duration, and status."""
    user_id = None if all_users else (current_user.get("user_id") if current_user else None)
    jobs = await list_jobs(user_id=user_id, limit=limit)
    return JobListResponse(jobs=jobs)


@router.delete("/jobs/{job_id}")
async def remove_job(job_id: str):
    """Delete a job and its uploaded audio files from disk and MongoDB."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    job_dir = settings.UPLOAD_DIR / job_id
    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)

    await delete_job(job_id)
    return {"status": "ok", "message": f"Job {job_id} deleted successfully."}


@router.post("/jobs/{job_id}/retry")
async def retry_job(job_id: str):
    """Retry a failed job from the beginning."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    await update_job_status(job_id, "queued", error=None, failed_stage=None)
    _dispatch_task(job_id)
    return {"status": "ok", "message": f"Job {job_id} re-queued for processing."}


@router.post("/jobs/{job_id}/ask", response_model=AskQuestionResponse)
async def ask_job_question(job_id: str, payload: AskQuestionRequest) -> AskQuestionResponse:
    """Ground-truth semantic Q&A over the recording's transcript with timestamp citations."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job["status"] != "done":
        raise HTTPException(status_code=400, detail="Recording is not yet fully processed.")

    res = ask_recording(
        question=payload.question,
        transcript=job.get("transcript", []),
        chapters=job.get("chapters", []),
    )
    return AskQuestionResponse(**res)


@router.get("/search", response_model=SemanticSearchResponse)
async def search_recordings(q: str = Query(..., min_length=1)) -> SemanticSearchResponse:
    """Search semantically across all completed recordings."""
    db = get_database()
    cursor = db["jobs"].find(
        {"status": "done"},
        {"_id": 0, "job_id": 1, "filename": 1, "chapters": 1, "transcript": 1},
    )
    done_jobs = await cursor.to_list(length=100)
    results = search_all_recordings(q, done_jobs)
    return SemanticSearchResponse(query=q, results=[SemanticSearchResult(**r) for r in results])


@router.put("/chapters/{job_id}")
async def update_chapters(job_id: str, payload: UpdateChaptersRequest):
    """Update chapter titles and summaries for a completed job."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    db = get_database()
    chapters_data = [ch.model_dump() for ch in payload.chapters]
    await db["jobs"].update_one(
        {"job_id": job_id},
        {"$set": {"chapters": chapters_data}},
    )
    return {"status": "ok", "message": "Chapters updated successfully", "chapters": chapters_data}


@router.put("/jobs/{job_id}/transcript")
async def update_transcript(job_id: str, payload: UpdateTranscriptRequest):
    """Update edited transcript sentences."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    db = get_database()
    transcript_data = [seg.model_dump() for seg in payload.transcript]
    await db["jobs"].update_one(
        {"job_id": job_id},
        {"$set": {"transcript": transcript_data}},
    )
    return {"status": "ok", "message": "Transcript updated successfully"}


@router.put("/jobs/{job_id}/speakers")
async def rename_speaker(job_id: str, payload: RenameSpeakerRequest):
    """Rename a speaker across all segments in this recording."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    success = await update_job_speakers(job_id, payload.old_speaker, payload.new_speaker)
    if not success:
        raise HTTPException(status_code=400, detail="Could not update speaker.")
    return {"status": "ok", "message": f"Renamed '{payload.old_speaker}' to '{payload.new_speaker}'"}
