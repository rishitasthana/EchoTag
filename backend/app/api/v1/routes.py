"""
EchoTag — API routes (v1).

Endpoints:
  POST /api/v1/upload        — Accept audio file, queue processing job
  GET  /api/v1/status/{id}   — Poll job status
  GET  /api/v1/results/{id}  — Fetch complete results (only when done)
  GET  /api/v1/audio/{id}    — Stream the original audio file to the player
"""
import mimetypes
from datetime import UTC

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse

from app.api.v1.exports import router as export_router
from app.api.v1.schemas import JobResult, StatusResponse, UploadResponse
from app.core.config import settings
from app.core.storage import get_audio_path, save_upload
from app.models.job import get_job
from app.worker.tasks import process_audio_task

router = APIRouter()
router.include_router(export_router)

_ALLOWED_MIME_PREFIXES = ("audio/", "video/")  # video/* covers .m4a on many systems


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_audio(file: UploadFile = File(...)) -> UploadResponse:  # noqa: B008
    """
    Accept an audio file upload, validate size, create a job doc, and dispatch
    the processing Celery task.
    """
    # ── 1. MIME type guard (best-effort; ffmpeg normalisation handles the rest) ──
    content_type = file.content_type or ""
    if not any(content_type.startswith(p) for p in _ALLOWED_MIME_PREFIXES):
        # Fall back to guessing from filename
        guessed, _ = mimetypes.guess_type(file.filename or "")
        if guessed is None or not any(guessed.startswith(p) for p in _ALLOWED_MIME_PREFIXES):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Uploaded file does not appear to be an audio file.",
            )

    # ── 2. Create job ID ──────────────────────────────────────────────────────
    job_id = __import__("uuid").uuid4().__str__()

    # ── 3. Persist file (streamed in 1MB chunks with size guard) ──────────────
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    saved_path = await save_upload(file, job_id, max_bytes=max_bytes)
    original_filename = saved_path.name   # e.g. "original.mp3"

    # ── 5. Insert job document ─────────────────────────────────────────────────
    # Re-use the job_id we already generated (bypass create_job's uuid generation)
    from datetime import datetime

    from app.core.database import get_database
    db = get_database()
    await db["jobs"].insert_one({
        "job_id": job_id,
        "filename": file.filename or original_filename,
        "original_path": original_filename,
        "upload_time": datetime.now(UTC),
        "status": "queued",
        "error": None,
        "transcript": [],
        "chapters": [],
        "filler_timestamps": [],
        "dead_air_timestamps": [],
        "highlight_clip_path": None,
    })

    # ── 6. Dispatch processing task ───────────────────────────────────────────
    def _dispatch_background():
        import threading
        def _run_in_thread():
            try:
                process_audio_task(job_id)
            except Exception as thread_exc:  # noqa: BLE001
                print(f"[routes] Background thread task failed: {thread_exc}")
        threading.Thread(target=_run_in_thread, daemon=True).start()

    try:
        from app.worker.celery_app import celery_app
        with celery_app.connection_for_write(timeout=1.0) as conn:
            conn.connect()
        process_audio_task.delay(job_id)
    except Exception as exc:  # noqa: BLE001
        print(f"[routes] Celery unavailable ({exc}), running task in background thread.")
        _dispatch_background()

    return UploadResponse(job_id=job_id)


@router.get("/status/{job_id}", response_model=StatusResponse)
async def get_status(job_id: str) -> StatusResponse:
    """Return current processing status for a job."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return StatusResponse(job_id=job_id, status=job["status"], error=job.get("error"))


@router.get("/results/{job_id}", response_model=JobResult)
async def get_results(job_id: str) -> JobResult:
    """
    Return the full job document.
    Available at any status, but meaningful only when status == 'done'.
    """
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return JobResult(**job)


@router.get("/audio/{job_id}")
async def stream_audio(job_id: str):
    """
    Stream the original audio file back to the browser player.
    Uses FastAPI's FileResponse which handles Range requests automatically.
    """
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


@router.put("/chapters/{job_id}")
async def update_chapters(job_id: str, payload: __import__("app.api.v1.schemas", fromlist=["UpdateChaptersRequest"]).UpdateChaptersRequest):
    """Update chapter titles and summaries for a completed job."""
    job = await get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")

    from app.core.database import get_database
    db = get_database()
    chapters_data = [ch.model_dump() for ch in payload.chapters]
    await db["jobs"].update_one(
        {"job_id": job_id},
        {"$set": {"chapters": chapters_data}}
    )
    return {"status": "ok", "message": "Chapters updated successfully", "chapters": chapters_data}


@router.get("/jobs")
async def get_recent_jobs(limit: int = 20):
    """Retrieve recent processing jobs (history)."""
    from app.core.database import get_database
    db = get_database()
    cursor = db["jobs"].find(
        {},
        {"_id": 0, "job_id": 1, "filename": 1, "upload_time": 1, "status": 1, "error": 1}
    ).sort("upload_time", -1).limit(limit)

    jobs = await cursor.to_list(length=limit)
    return {"jobs": jobs}

