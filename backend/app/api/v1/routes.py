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
import hashlib
import json
import mimetypes
import re
import shutil
import threading
import uuid
from pathlib import Path
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from pipeline.chapter_editor import apply_chapter_edit, mark_lens_outputs_stale
from pipeline.clips import extract_media_clip
from pipeline.compare import compare_recordings
from pipeline.density import compute_density_series
from pipeline.embeddings import compute_embeddings, find_related_chapters
from pipeline.entities import (
    VALID_ENTITY_TYPES,
    aggregate_library_entities,
    extract_chapter_entities,
    find_entity_mentions,
    get_spacy_status,
)
from pipeline.evaluation import load_benchmark_results
from pipeline.lens_common import ensure_chapter_ids
from pipeline.lens_heuristic import generate_lens_output, infer_suggested_lens
from pipeline.live_capture import (
    acquire_live_session,
    is_speech_chunk,
    release_live_session,
    transcribe_pcm_window,
    write_pcm_to_wav,
)
from pipeline.pii_redaction import redact_job_payload
from pipeline.qa_engine import ask_recording, search_all_recordings
from pipeline.sentiment import analyze_sentiment_timeline
from pipeline.summary_variants import SummaryLength, generate_summary_variant
from pipeline.thumbnails import generate_chapter_thumbnails
from pipeline.voice_speakers import is_available as voice_model_available
from pydantic import ValidationError

from app.api.v1.auth import (
    bearer_scheme,
    get_current_user,
    get_owned_resource_or_404,
    require_current_user,
    require_job_owner,
    require_job_role,
    require_non_demo_user,
    resolve_authorized_job,
)
from app.api.v1.auth import router as auth_router
from app.api.v1.exports import router as export_router
from app.api.v1.library import router as library_router
from app.api.v1.monitoring import router as monitoring_router
from app.api.v1.schemas import (
    ApiKeyCreatedResponse,
    ApiKeyCreateRequest,
    ApiKeyItem,
    ApiKeyListResponse,
    AskQuestionRequest,
    AskQuestionResponse,
    ClipRequest,
    CompareRequest,
    CompareResponse,
    CreatePlaylistRequest,
    DetectSpeakersRequest,
    EntitiesIndexResponse,
    EntityMentionsResponse,
    GenerateLensRequest,
    ImportUrlRequest,
    IntegrationActionResponse,
    IntegrationSettingsResponse,
    IntegrationSettingsUpdateRequest,
    JobListResponse,
    JobResult,
    LensEnvelopeResponse,
    LensName,
    PipelineOptions,
    PlaylistListResponse,
    PlaylistResponse,
    RelatedChaptersResponse,
    RenameSpeakerRequest,
    SemanticSearchResponse,
    SemanticSearchResult,
    StatusResponse,
    SubscriptionCheckResponse,
    SubscriptionCreateRequest,
    SubscriptionItem,
    SubscriptionListResponse,
    SummaryVariantResponse,
    UpdateActionItemRequest,
    UpdateChaptersRequest,
    UpdateLensRequest,
    UpdateProgressRequest,
    UpdateTitleRequest,
    UpdateTranscriptRequest,
    UploadResponse,
    VocabularyCreateRequest,
    VocabularyItemResponse,
    VocabularyListResponse,
    VocabularyUpdateRequest,
    WebhookCreatedResponse,
    WebhookCreateRequest,
    WebhookDeliveriesResponse,
    WebhookDeliveryItem,
    WebhookItem,
    WebhookListResponse,
)
from app.api.v1.workspaces import router as workspaces_router
from app.core.config import settings
from app.core.database import get_database
from app.core.logging_config import audit_log
from app.core.rate_limit import check_rate_limit
from app.core.security import decode_access_token
from app.core.storage import (
    check_clamav_scan,
    enforce_user_upload_quota,
    get_audio_path,
    resolve_thumbnail_path,
    save_remote_url,
    save_upload,
    validate_media_magic_bytes,
    validate_media_with_ffprobe,
    validate_safe_remote_url,
)
from app.models.api_key import (
    authenticate_api_key,
    create_api_key,
    list_api_keys,
    revoke_api_key,
)
from app.models.integration import (
    get_user_integration_settings,
    upsert_user_integration_settings,
)
from app.models.job import (
    _new_job_doc,
    create_share_token,
    delete_job,
    find_job_by_hash,
    get_job,
    get_job_by_share_token,
    list_jobs,
    revoke_share_token,
    update_job_action_item,
    update_job_chapters_and_lenses,
    update_job_lens,
    update_job_lens_output,
    update_job_progress,
    update_job_speakers,
    update_job_status,
    update_job_summary_variant,
    update_job_title,
    update_job_transcript,
)
from app.models.playlist import (
    create_playlist,
    delete_playlist,
    get_playlist,
    list_playlists,
)
from app.models.stream_token import validate_stream_token
from app.models.subscription import (
    count_user_subscriptions,
    create_subscription,
    delete_subscription,
    get_subscription_raw,
    list_subscriptions,
)
from app.models.user import get_user_by_id
from app.models.vocabulary import (
    add_vocabulary_term,
    delete_vocabulary_term,
    list_vocabulary_terms,
    update_vocabulary_term,
)
from app.models.webhook import (
    create_webhook,
    delete_webhook,
    get_webhook,
    list_webhook_deliveries,
    list_webhooks,
)
from app.models.workspace import visible_jobs_query
from app.services import speaker_detection
from app.services.integrations import (
    export_job_to_notion,
    export_markdown_to_notion,
    send_job_email_digest,
    send_job_to_slack,
    send_slack_message,
    send_smtp_email,
)
from app.services.rss_feeds import check_rss_subscription
from app.services.webhooks import deliver_single_webhook
from app.worker.tasks import process_audio_task

router = APIRouter()
public_router = APIRouter()
stream_router = APIRouter()
private_router = APIRouter(dependencies=[Depends(require_current_user)])
router.include_router(export_router)
router.include_router(auth_router)
router.include_router(library_router)
router.include_router(workspaces_router)
router.include_router(monitoring_router)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def _inline_content_disposition(filename: str) -> str:
    """Build an inline Content-Disposition value; HTTP headers are latin-1, so encode other names (RFC 6266)."""
    if filename.isascii() and filename.isprintable() and not set(filename) & {'"', "\\"}:
        return f'inline; filename="{filename}"'
    return f"inline; filename*=utf-8''{quote(filename, safe='')}"


def _serve_media_with_range(
    request: Request,
    file_path: Path,
    media_type: str,
    filename: str,
):
    """Serve media supporting HTTP 206 Partial Content Range requests and Accept-Ranges."""
    file_size = file_path.stat().st_size
    range_header = request.headers.get("range")
    if not range_header:
        return FileResponse(
            path=str(file_path),
            media_type=media_type,
            filename=filename,
            headers={
                "Accept-Ranges": "bytes",
                "Referrer-Policy": "no-referrer",
            },
        )

    range_val = range_header.strip().lower()
    if not range_val.startswith("bytes=") or "," in range_val:
        raise HTTPException(
            status_code=416,
            detail="Invalid byte range.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    byte_spec = range_val[len("bytes="):]
    start_str, sep, end_str = byte_spec.partition("-")
    if not sep:
        raise HTTPException(
            status_code=416,
            detail="Malformed byte range.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    try:
        if start_str == "":
            suffix_len = int(end_str)
            if suffix_len <= 0:
                raise ValueError("Invalid suffix length")
            start = max(0, file_size - suffix_len)
            end = file_size - 1
        else:
            start = int(start_str)
            end = int(end_str) if end_str else file_size - 1
    except ValueError as exc:
        raise HTTPException(
            status_code=416,
            detail="Non-numeric byte range.",
            headers={"Content-Range": f"bytes */{file_size}"},
        ) from exc

    if file_size == 0 or start < 0 or start >= file_size or end < start:
        raise HTTPException(
            status_code=416,
            detail="Requested range not satisfiable.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    end = min(end, file_size - 1)
    content_length = end - start + 1

    def _iter_range():
        with file_path.open("rb") as fh:
            fh.seek(start)
            remaining = content_length
            while remaining > 0:
                chunk = fh.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        _iter_range(),
        status_code=206,
        media_type=media_type,
        headers={
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
            "Content-Disposition": _inline_content_disposition(filename),
            "Referrer-Policy": "no-referrer",
        },
    )


def _dispatch_task(job_id: str) -> None:
    """Dispatch processing task via Celery if Redis responds quickly, else run in background thread."""
    def _run_in_thread():
        try:
            process_audio_task(job_id)
        except Exception as thread_exc:  # noqa: BLE001
            print(f"[routes] Background thread task failed: {thread_exc}")

    try:
        import redis

        r_client = redis.Redis.from_url(
            settings.REDIS_URL,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
        )
        try:
            r_client.ping()
        finally:
            r_client.close()
        process_audio_task.delay(job_id)
    except Exception as exc:  # noqa: BLE001
        print(f"[routes] Celery/Redis unavailable ({exc}), running task in background thread.")
        threading.Thread(target=_run_in_thread, daemon=True).start()


def _validate_pipeline_options(raw_options: dict | None) -> dict:
    """Validate and normalize upload pipeline options with PipelineOptions schema."""
    if not raw_options:
        return PipelineOptions().model_dump()
    if not isinstance(raw_options, dict):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Pipeline options must be a JSON object.",
        )
    try:
        return PipelineOptions(**raw_options).model_dump()
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid pipeline options: {exc.errors()[0].get('msg', 'validation error')}",
        ) from exc


@private_router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_audio(
    file: UploadFile = File(...),  # noqa: B008
    force: bool = Query(False),
    options: str | None = Form(None),
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> UploadResponse:
    """
    Accept an audio/video upload, verify media streams with ffprobe (not extension),
    check for duplicates via SHA-256 hash, create job doc, and dispatch processing task.
    """
    # Parse and validate options JSON if present
    raw_options: dict | None = None
    if options:
        try:
            raw_options = json.loads(options)
        except (json.JSONDecodeError, TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Malformed JSON in pipeline options.",
            ) from exc
    options_dict = _validate_pipeline_options(raw_options)

    # Enforce per-user daily, concurrent, and storage quotas
    user_id = current_user["user_id"]
    await enforce_user_upload_quota(user_id)

    # ── 1. Persist file & Verify header + container + optional ClamAV ─────────
    job_id = __import__("uuid").uuid4().__str__()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    try:
        saved_path, file_hash = await save_upload(file, job_id, max_bytes=max_bytes)
        validate_media_magic_bytes(saved_path)
        validate_media_with_ffprobe(saved_path)
        check_clamav_scan(saved_path)
    except HTTPException:
        shutil.rmtree(settings.UPLOAD_DIR / job_id, ignore_errors=True)
        raise
    original_filename = saved_path.name
    if not force:
        existing = await find_job_by_hash(file_hash, user_id=user_id)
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
    db = get_database()
    doc = _new_job_doc(
        job_id,
        file.filename or original_filename,
        original_filename,
        file_hash=file_hash,
        user_id=user_id,
        options=options_dict,
    )
    await db["jobs"].insert_one(doc)

    # ── 5. Dispatch task ──────────────────────────────────────────────────────
    _dispatch_task(job_id)
    return UploadResponse(job_id=job_id)


@private_router.post("/import-url", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def import_url_audio(
    payload: ImportUrlRequest,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> UploadResponse:
    """
    Download audio from remote YouTube, podcast, or direct web stream URL,
    register job, and trigger processing pipeline.
    """
    user_id = current_user["user_id"]
    await enforce_user_upload_quota(user_id)

    job_id = __import__("uuid").uuid4().__str__()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    try:
        saved_path, file_hash, derived_title = await save_remote_url(payload.url, job_id, max_bytes=max_bytes)
        validate_media_magic_bytes(saved_path)
        validate_media_with_ffprobe(saved_path)
        check_clamav_scan(saved_path)
    except HTTPException:
        shutil.rmtree(settings.UPLOAD_DIR / job_id, ignore_errors=True)
        raise
    original_filename = saved_path.name
    if not payload.force:
        existing = await find_job_by_hash(file_hash, user_id=user_id)
        if existing:
            temp_dir = settings.UPLOAD_DIR / job_id
            if temp_dir.exists():
                shutil.rmtree(temp_dir, ignore_errors=True)
            return UploadResponse(
                job_id=existing["job_id"],
                message=f"Duplicate detected: matching recording '{existing.get('filename')}' was already processed.",
            )

    options_dict = _validate_pipeline_options(payload.options)
    db = get_database()
    doc = _new_job_doc(
        job_id,
        derived_title,
        original_filename,
        file_hash=file_hash,
        user_id=user_id,
        options=options_dict,
        title=derived_title,
    )
    await db["jobs"].insert_one(doc)

    _dispatch_task(job_id)
    return UploadResponse(job_id=job_id, message=f"Imported '{derived_title}' and queued for processing.")


@stream_router.get("/jobs/{job_id}/events")
async def job_events(
    job_id: str,
    token: str | None = Query(None),
    stream_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """
    Stream real-time status and stage updates using Server-Sent Events (SSE).
    Requires `Authorization: Bearer` or `X-API-Key` header (URL tokens rejected).
    """
    await resolve_authorized_job(
        job_id,
        allow_share_token=False,
        allow_stream_token=False,
        require_scope="read",
        token=token,
        stream_token=stream_token,
        credentials=credentials,
        api_key=x_api_key,
    )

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
                "progress": job.get("transcription_progress") if current_status == "transcribing" else None,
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
            "Referrer-Policy": "no-referrer",
        },
    )


@private_router.get("/status/{job_id}", response_model=StatusResponse)
async def get_status(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> StatusResponse:
    """Return current processing status for an owned job."""
    job = await require_job_role(job_id, current_user)
    return StatusResponse(
        job_id=job_id,
        status=job["status"],
        error=job.get("error"),
        progress=job.get("transcription_progress") if job["status"] == "transcribing" else None,
    )


def _attach_chapter_thumb_urls(job_id: str, chapters: list[dict]) -> list[dict]:
    enriched: list[dict] = []
    for ch in ensure_chapter_ids(chapters):
        item = dict(ch)
        item["thumbnail_url"] = f"/api/v1/jobs/{job_id}/chapters/{item['chapter_id']}/thumbnail"
        enriched.append(item)
    return enriched


def _enrich_job_payload(job: dict) -> dict:
    """Ensure media_type, duration, stable chapter_ids, thumbnail URLs, and lens defaults are present when returning results."""
    fn = (job.get("filename") or "").lower()
    if not job.get("media_type"):
        job["media_type"] = "video" if fn.endswith((".mp4", ".mov", ".mkv", ".webm", ".avi")) else "audio"
    if not job.get("duration"):
        transcript = job.get("transcript") or []
        chapters = job.get("chapters") or []
        if transcript:
            job["duration"] = round(max(float(s.get("end") or s.get("start") or 0.0) for s in transcript), 3)
        elif chapters:
            job["duration"] = round(max(float(c.get("end") or c.get("end_time") or c.get("start") or 0.0) for c in chapters), 3)
    if job.get("transcript"):
        clean_transcript = []
        for seg in job["transcript"]:
            s_copy = dict(seg)
            s_copy.pop("embedding", None)
            clean_transcript.append(s_copy)
        job["transcript"] = clean_transcript
    if job.get("chapters"):
        enriched_chs = _attach_chapter_thumb_urls(job["job_id"], job["chapters"])
        clean_chs = []
        for ch in enriched_chs:
            c_copy = dict(ch)
            c_copy.pop("embedding", None)
            clean_chs.append(c_copy)
        if any("entities" not in c for c in clean_chs):
            clean_chs, _ = extract_chapter_entities(clean_chs, job.get("transcript") or [])
        job["chapters"] = clean_chs
    if not job.get("density_series") and (job.get("chapters") or job.get("transcript")):
        job["density_series"] = compute_density_series(
            job.get("chapters") or [],
            job.get("transcript") or [],
            duration=float(job.get("duration") or 0.0),
        )
    if not job.get("sentiment_timeline") and job.get("transcript"):
        job["sentiment_timeline"] = analyze_sentiment_timeline(
            job.get("transcript") or [],
            duration=float(job.get("duration") or 0.0),
        )
    if not job.get("diarization_mode"):
        job["diarization_mode"] = "speaker_turns"
    if not job.get("lens"):
        job["lens"] = "overview"
    if not job.get("suggested_lens"):
        job["suggested_lens"] = infer_suggested_lens(
            job.get("transcript") or [],
            job.get("chapters") or [],
            duration=float(job.get("duration") or 0.0),
        )
    lens_outputs = dict(job.get("lens_outputs") or {})
    if job.get("study_guide") and "study" not in lens_outputs:
        lens_outputs["study"] = {
            "generated_by": job["study_guide"].get("engine") or "local",
            "generated_at": "",
            "stale": False,
            "items": job["study_guide"],
        }
    job["lens_outputs"] = lens_outputs
    return job


@private_router.get("/results/{job_id}", response_model=JobResult)
async def get_results(
    job_id: str,
    redact: bool = Query(False),
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> JobResult:
    """Return full job document for the owner, optionally applying PII redaction on the response view."""
    job = await require_job_role(job_id, current_user)
    if job["access_role"] != "owner":
        # The public link is the owner's to give out, and each person has their own place in the recording.
        job["share_token"] = None
        job["workspace_ids"] = []
        job["playback_position"] = (job.get("member_positions") or {}).get(current_user["user_id"], 0.0)
    enriched = _enrich_job_payload(job)
    if redact:
        enriched = redact_job_payload(enriched)
    return JobResult(**enriched)


@stream_router.get("/media/{job_id}")
async def stream_media(
    job_id: str,
    request: Request,
    token: str | None = Query(None),
    stream_token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Stream original audio or video file with HTTP Range (206 Partial Content) support for owner or shared link."""
    job = await resolve_authorized_job(
        job_id,
        allow_share_token=True,
        allow_stream_token=True,
        require_scope="read",
        token=token,
        stream_token=stream_token,
        share_token=share_token,
        credentials=credentials,
        api_key=x_api_key,
    )

    audio_path = get_audio_path(job_id, job["original_path"])
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Media file not found on server.")

    media_type, _ = mimetypes.guess_type(str(audio_path))
    return _serve_media_with_range(request, audio_path, media_type or "application/octet-stream", job["filename"])


@stream_router.get("/audio/{job_id}")
async def stream_audio(
    job_id: str,
    request: Request,
    token: str | None = Query(None),
    stream_token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Backward-compatible alias for `/media/{job_id}` with HTTP Range support."""
    return await stream_media(
        job_id,
        request,
        token=token,
        stream_token=stream_token,
        share_token=share_token,
        credentials=credentials,
        x_api_key=x_api_key,
    )


@public_router.get("/jobs", response_model=JobListResponse)
async def get_recent_jobs(
    limit: int = 50,
    current_user: dict | None = Depends(get_current_user),  # noqa: B008
) -> JobListResponse:
    """Retrieve the authenticated user's recent processing jobs (returns empty list when signed out)."""
    if not current_user:
        return JobListResponse(jobs=[])

    jobs = await list_jobs(user_id=current_user["user_id"], limit=limit)
    return JobListResponse(jobs=jobs)


@private_router.delete("/jobs/{job_id}")
async def remove_job(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Delete an owned job and its uploaded media files from disk and MongoDB."""
    await require_job_owner(job_id, current_user)

    job_dir = settings.UPLOAD_DIR / job_id
    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)

    await delete_job(job_id)
    return {"status": "ok", "message": f"Job {job_id} deleted successfully."}


@private_router.post("/jobs/{job_id}/retry")
async def retry_job(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Retry an owned failed job from the beginning."""
    await require_job_owner(job_id, current_user)

    await update_job_status(job_id, "queued", error=None, failed_stage=None)
    _dispatch_task(job_id)
    return {"status": "ok", "message": f"Job {job_id} re-queued for processing."}


@private_router.post("/jobs/{job_id}/ask", response_model=AskQuestionResponse)
async def ask_job_question(
    job_id: str,
    payload: AskQuestionRequest,
    request: Request,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> AskQuestionResponse:
    """Ground-truth semantic Q&A over an owned recording's transcript with timestamp citations."""
    check_rate_limit(f"ask:{current_user['user_id']}", settings.ASK_RATE_LIMIT_PER_MIN)

    job = await require_job_role(job_id, current_user)
    if job["status"] != "done":
        raise HTTPException(status_code=400, detail="Recording is not yet fully processed.")

    res = ask_recording(
        question=payload.question,
        transcript=job.get("transcript", []),
        chapters=job.get("chapters", []),
        speaker=payload.speaker,
    )
    return AskQuestionResponse(**res)


@private_router.get("/search", response_model=SemanticSearchResponse)
async def search_recordings(
    q: str = Query(..., min_length=1),
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> SemanticSearchResponse:
    """Search semantically across the user's completed recordings and those shared with them."""
    db = get_database()
    cursor = db["jobs"].find(
        {"$and": [{"status": "done"}, await visible_jobs_query(current_user["user_id"])]},
        {"_id": 0, "job_id": 1, "filename": 1, "title": 1, "chapters": 1, "transcript": 1},
    )
    done_jobs = await cursor.to_list(length=100)
    for j in done_jobs:
        if j.get("chapters"):
            j["chapters"] = _attach_chapter_thumb_urls(j["job_id"], j["chapters"])
    results = search_all_recordings(q, done_jobs)
    return SemanticSearchResponse(query=q, results=[SemanticSearchResult(**r) for r in results])


def _refresh_affected_thumbnails(job: dict, chapters: list[dict], recomputed_ids: list[str]) -> list[dict]:
    """Generate thumbnails only for recomputed chapters or chapters missing a file on disk."""
    target_indices: list[int] = []
    targets: list[dict] = []
    job_id = job["job_id"]
    for idx, ch in enumerate(chapters):
        cid = ch.get("chapter_id")
        existing = resolve_thumbnail_path(job_id, ch.get("thumbnail_path"))
        if cid in recomputed_ids or existing is None:
            target_indices.append(idx)
            targets.append(ch)
    if not targets:
        return chapters
    generated = generate_chapter_thumbnails(
        job_id,
        targets,
        original_filename=job.get("filename"),
        original_rel_path=job.get("original_path"),
    )
    out = list(chapters)
    for list_pos, updated_ch in zip(target_indices, generated, strict=True):
        out[list_pos] = updated_ch
    return out


def _finalize_chapter_derived_data(
    job: dict,
    updated_chapters: list[dict],
    recomputed_ids: list[str],
) -> tuple[list[dict], dict]:
    """Refresh thumbnails, entities, embeddings, and density for edited chapters off the event loop."""
    updated_chapters = _refresh_affected_thumbnails(job, updated_chapters, recomputed_ids)
    transcript = job.get("transcript") or []
    if recomputed_ids:
        sub_chs = [ch for ch in updated_chapters if ch.get("chapter_id") in recomputed_ids]
        if sub_chs:
            sub_ent_chs, _ = extract_chapter_entities(sub_chs, transcript)
            try:
                _, sub_emb_chs = compute_embeddings([], sub_ent_chs)
            except Exception:  # noqa: BLE001
                sub_emb_chs = sub_ent_chs
            by_cid = {c["chapter_id"]: c for c in sub_emb_chs}
            updated_chapters = [by_cid.get(c["chapter_id"], c) for c in updated_chapters]
    fresh_density = compute_density_series(
        updated_chapters,
        transcript,
        duration=float(job.get("duration") or 0.0),
    )
    return updated_chapters, fresh_density


async def _apply_and_persist_chapter_edit(
    job_id: str,
    payload: UpdateChaptersRequest,
    current_user: dict,
):
    job = await require_job_role(job_id, current_user, "editor")

    chapters_payload = [ch.model_dump() for ch in payload.chapters] if payload.chapters is not None else None
    try:
        updated_chapters, affected_ids, recomputed_ids = await asyncio.to_thread(
            apply_chapter_edit,
            job,
            action=payload.action,
            chapters_payload=chapters_payload,
            chapter_id=payload.chapter_id,
            title=payload.title,
            sentence_index=payload.sentence_index,
            recompute_summaries=payload.recompute_summaries,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    updated_chapters, fresh_density = await asyncio.to_thread(
        _finalize_chapter_derived_data,
        job,
        updated_chapters,
        recomputed_ids,
    )
    updated_lenses = mark_lens_outputs_stale(job.get("lens_outputs"), affected_ids)
    await update_job_chapters_and_lenses(
        job_id,
        updated_chapters,
        updated_lenses,
        density_series=fresh_density,
    )

    return {
        "status": "ok",
        "message": "Chapters updated successfully",
        "chapters": _attach_chapter_thumb_urls(job_id, updated_chapters),
        "affected_chapter_ids": affected_ids,
        "summaries_recomputed": recomputed_ids,
        "lens_outputs": updated_lenses,
        "density_series": fresh_density,
    }


@private_router.put("/jobs/{job_id}/chapters")
async def update_job_chapters(
    job_id: str,
    payload: UpdateChaptersRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Rename, merge, split, or update chapters; recompute affected summaries and mark lenses stale."""
    return await _apply_and_persist_chapter_edit(job_id, payload, current_user)


@private_router.put("/chapters/{job_id}")
async def update_chapters(
    job_id: str,
    payload: UpdateChaptersRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Backward-compatible alias for updating job chapters."""
    return await _apply_and_persist_chapter_edit(job_id, payload, current_user)


@stream_router.get("/jobs/{job_id}/chapters/{chapter_id}/thumbnail")
async def get_chapter_thumbnail(
    job_id: str,
    chapter_id: str,
    token: str | None = Query(None),
    stream_token: str | None = Query(None),
    share_token: str | None = Query(None),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    x_api_key: str | None = Header(None, alias="X-API-Key"),
):
    """Serve the stored video keyframe or audio waveform thumbnail via Bearer JWT, `X-API-Key`, or `share_token`."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", chapter_id):
        raise HTTPException(status_code=422, detail="Invalid chapter identifier.")

    job = await resolve_authorized_job(
        job_id,
        allow_share_token=True,
        allow_stream_token=False,
        require_scope="read",
        token=token,
        stream_token=stream_token,
        share_token=share_token,
        credentials=credentials,
        api_key=x_api_key,
    )

    chapters = ensure_chapter_ids(job.get("chapters") or [])
    target_idx = next((i for i, c in enumerate(chapters) if c["chapter_id"] == chapter_id), -1)
    if target_idx < 0:
        raise HTTPException(status_code=404, detail="Chapter not found.")

    target_ch = chapters[target_idx]
    thumb_file = resolve_thumbnail_path(job_id, target_ch.get("thumbnail_path"))
    if thumb_file is None:
        generated = generate_chapter_thumbnails(
            job_id,
            [target_ch],
            original_filename=job.get("filename"),
            original_rel_path=job.get("original_path"),
        )
        if generated and generated[0].get("thumbnail_path"):
            chapters[target_idx] = generated[0]
            await update_job_chapters_and_lenses(job_id, chapters, job.get("lens_outputs") or {})
            thumb_file = resolve_thumbnail_path(job_id, generated[0].get("thumbnail_path"))

    if thumb_file is None:
        raise HTTPException(status_code=404, detail="Chapter thumbnail not available.")

    media_type = "image/jpeg" if thumb_file.suffix.lower() in (".jpg", ".jpeg") else "image/png"
    return FileResponse(
        path=str(thumb_file),
        media_type=media_type,
        headers={"Referrer-Policy": "no-referrer"},
    )


@public_router.get("/evaluation")
async def get_evaluation_metrics():
    """Return stored WER, Pk, and WindowDiff benchmark results, or instructions if not yet run."""
    data = load_benchmark_results()
    if data is None:
        return {
            "available": False,
            "results": None,
            "command": "cd backend && python -m pipeline.evaluation",
            "instructions": (
                "No stored benchmark JSON file found. Run the evaluation benchmark script "
                "to compute WER, Pk, and WindowDiff on the reference dataset."
            ),
        }
    return {"available": True, "results": data}


@private_router.put("/jobs/{job_id}/transcript")
async def update_transcript(
    job_id: str,
    payload: UpdateTranscriptRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Update edited transcript sentences for an owned job."""
    await require_job_role(job_id, current_user, "editor")

    await update_job_transcript(job_id, [seg.model_dump() for seg in payload.transcript])
    return {"status": "ok", "message": "Transcript updated successfully"}


@private_router.put("/jobs/{job_id}/speakers")
async def rename_speaker(
    job_id: str,
    payload: RenameSpeakerRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Rename a speaker across all segments in an owned recording."""
    await require_job_role(job_id, current_user, "editor")

    success = await update_job_speakers(job_id, payload.old_speaker, payload.new_speaker)
    if not success:
        raise HTTPException(status_code=400, detail="Could not update speaker.")
    return {"status": "ok", "message": f"Renamed '{payload.old_speaker}' to '{payload.new_speaker}'"}


@private_router.post("/jobs/{job_id}/speakers/detect", status_code=status.HTTP_202_ACCEPTED)
async def detect_speakers(
    job_id: str,
    payload: DetectSpeakersRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Recognise the speakers by voice again. Replaces the current labels, including names given by hand."""
    check_rate_limit(f"lens_gen:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)
    job = await require_job_role(job_id, current_user, "editor")
    if job.get("status") != "done" or not job.get("transcript"):
        raise HTTPException(status_code=409, detail="This recording has no finished transcript yet.")
    if not voice_model_available():
        raise HTTPException(status_code=503, detail=speaker_detection.model_missing_message())
    if not await speaker_detection.claim(job_id):
        raise HTTPException(status_code=409, detail="The speakers are already being recognised.")
    speaker_detection.start(job_id, payload.speakers)
    return {"status": "ok"}


@private_router.get("/jobs/{job_id}/speakers/detect")
async def get_speaker_detection(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """How speaker recognition is going: status (running, done or failed), progress and error."""
    job = await require_job_role(job_id, current_user)
    return job.get("speaker_detection") or {"status": "idle", "progress": 0.0, "error": None}


@private_router.put("/jobs/{job_id}/progress")
async def update_progress(
    job_id: str,
    payload: UpdateProgressRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Save audio playback position for an owned recording."""
    job = await require_job_role(job_id, current_user)

    is_owner = job["access_role"] == "owner"
    await update_job_progress(job_id, payload.position, member_id=None if is_owner else current_user["user_id"])
    return {"status": "ok", "playback_position": payload.position}


@private_router.put("/jobs/{job_id}/action-items/{idx}")
async def update_action_item(
    job_id: str,
    idx: int,
    payload: UpdateActionItemRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Toggle action item completion state on an owned recording."""
    await require_job_role(job_id, current_user, "editor")

    updated_items = await update_job_action_item(job_id, idx, payload.done)
    if updated_items is None:
        raise HTTPException(status_code=404, detail="Action item could not be updated.")

    return {"status": "ok", "action_items": updated_items}


@private_router.put("/jobs/{job_id}/title")
async def update_title(
    job_id: str,
    payload: UpdateTitleRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Update title of an owned recording."""
    trimmed = payload.title.strip()
    if not trimmed:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title cannot be empty.")

    await require_job_role(job_id, current_user, "editor")

    await update_job_title(job_id, trimmed)
    return {"status": "ok", "title": trimmed}


@private_router.post("/jobs/{job_id}/share")
async def share_job(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Generate or retrieve a public read-only share token for an owned job."""
    job = await require_job_owner(job_id, current_user)

    token = job.get("share_token")
    if not token:
        token = await create_share_token(job_id)
        audit_log("share.created", user_id=current_user["user_id"], job_id=job_id)

    return {
        "status": "ok",
        "share_token": token,
        "share_url": f"/shared/{token}",
    }


@private_router.delete("/jobs/{job_id}/share")
async def revoke_job_share(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Revoke the active public share token for an owned job."""
    await require_job_owner(job_id, current_user)
    await revoke_share_token(job_id)
    audit_log("share.revoked", user_id=current_user["user_id"], job_id=job_id)
    return {"status": "ok", "message": "Share link revoked."}


@private_router.post("/jobs/{job_id}/lens/{lens}/generate", response_model=LensEnvelopeResponse)
async def generate_job_lens(
    job_id: str,
    lens: LensName,
    payload: GenerateLensRequest | None = None,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> LensEnvelopeResponse:
    """Generate or partially regenerate a specific lens (`overview|study|meeting|podcast`) for an owned job."""
    check_rate_limit(f"lens_gen:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)

    job = await require_job_role(job_id, current_user, "editor")
    if job.get("status") != "done":
        raise HTTPException(status_code=400, detail="Recording is not finished processing yet.")

    chapter_ids = payload.chapter_ids if payload else None
    if chapter_ids is not None:
        if len(chapter_ids) == 0:
            raise HTTPException(status_code=422, detail="chapter_ids cannot be empty when provided.")
        chapters = ensure_chapter_ids(job.get("chapters") or [])
        known_ids = {c["chapter_id"] for c in chapters}
        unknown = [cid for cid in chapter_ids if cid not in known_ids]
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown chapter_ids: {', '.join(unknown)}")

    envelope = generate_lens_output(job, lens, chapter_ids=chapter_ids)
    await update_job_lens_output(job_id, lens, envelope, sync_study_guide=(lens == "study"))
    return LensEnvelopeResponse(lens=lens, **envelope)


@private_router.get("/jobs/{job_id}/lens/{lens}", response_model=LensEnvelopeResponse)
async def get_job_lens(
    job_id: str,
    lens: LensName,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> LensEnvelopeResponse:
    """Retrieve stored lens output (`overview|study|meeting|podcast`) for an owned job."""
    job = await require_job_role(job_id, current_user)

    lens_outputs = job.get("lens_outputs") or {}
    envelope = lens_outputs.get(lens)
    if not envelope and lens == "study" and job.get("study_guide"):
        envelope = {
            "generated_by": job["study_guide"].get("engine") or "local",
            "generated_at": "",
            "stale": False,
            "items": job["study_guide"],
        }
    if not envelope:
        raise HTTPException(status_code=404, detail=f"Lens '{lens}' has not been generated yet.")
    return LensEnvelopeResponse(lens=lens, **envelope)


@private_router.put("/jobs/{job_id}/lens")
async def set_job_lens(
    job_id: str,
    payload: UpdateLensRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Persist the active viewing lens (`overview|study|meeting|podcast`) for an owned job."""
    await require_job_role(job_id, current_user, "editor")

    await update_job_lens(job_id, payload.lens)
    return {"status": "ok", "lens": payload.lens}


@private_router.post("/jobs/{job_id}/study-guide")
async def regenerate_study_guide(
    job_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Alias for the `study` lens generator, kept backward-compatible."""
    check_rate_limit(f"lens_gen:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)

    job = await require_job_role(job_id, current_user, "editor")
    if job.get("status") != "done":
        raise HTTPException(status_code=400, detail="Recording is not finished processing yet.")

    envelope = generate_lens_output(job, "study")
    await update_job_lens_output(job_id, "study", envelope, sync_study_guide=True)
    return {"status": "ok", "study_guide": envelope["items"], "lens_output": envelope}


@public_router.get("/shared/{token}", response_model=JobResult)
async def get_shared_recording(token: str, redact: bool = Query(False)) -> JobResult:
    """Public read-only recording view, with optional PII redaction view (`?redact=true`)."""
    job = await get_job_by_share_token(token)
    if not job:
        raise HTTPException(status_code=404, detail="Shared recording link not found or expired.")
    job["workspace_ids"] = []
    enriched = _enrich_job_payload(job)
    if redact:
        enriched = redact_job_payload(enriched)
    return JobResult(**enriched)


@public_router.get("/shared/{token}/audio")
async def stream_shared_audio(token: str, request: Request):
    """Public read-only media stream for shared links with HTTP Range support."""
    if request.query_params.get("token") is not None or request.query_params.get("stream_token") is not None:
        raise HTTPException(
            status_code=401,
            detail="Main authentication or stream token is not allowed in shared media query parameters.",
        )
    job = await get_job_by_share_token(token)
    if not job:
        raise HTTPException(status_code=404, detail="Shared recording link not found.")

    audio_path = get_audio_path(job["job_id"], job["original_path"])
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found on server.")

    media_type, _ = mimetypes.guess_type(str(audio_path))
    return _serve_media_with_range(request, audio_path, media_type or "audio/mpeg", job["filename"])


@private_router.get("/entities", response_model=EntitiesIndexResponse)
async def get_library_entities(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> EntitiesIndexResponse:
    """List extracted entities across the authenticated user's completed recordings grouped by type."""
    db = get_database()
    cursor = db["jobs"].find(
        {"status": "done", "user_id": current_user["user_id"]},
        {"_id": 0, "job_id": 1, "filename": 1, "title": 1, "chapters": 1, "transcript": 1},
    )
    done_jobs = await cursor.to_list(length=200)
    spacy_info = get_spacy_status()
    grouped = aggregate_library_entities(done_jobs)
    return EntitiesIndexResponse(
        entities=grouped,
        engine=spacy_info["engine"],
        spacy_available=spacy_info["available"],
    )


@private_router.get("/entities/{entity_type}/{value}", response_model=EntityMentionsResponse)
async def get_entity_mentions_detail(
    entity_type: str,
    value: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> EntityMentionsResponse:
    """Return every timestamped mention of a specific entity across the user's recordings."""
    norm_type = entity_type.strip().lower()
    if norm_type not in VALID_ENTITY_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid entity type '{entity_type}'. Expected one of: {', '.join(VALID_ENTITY_TYPES)}.",
        )
    norm_val = value.strip()
    if not norm_val:
        raise HTTPException(status_code=422, detail="Entity value cannot be empty.")

    db = get_database()
    cursor = db["jobs"].find(
        {"status": "done", "user_id": current_user["user_id"]},
        {"_id": 0, "job_id": 1, "filename": 1, "title": 1, "chapters": 1, "transcript": 1},
    )
    done_jobs = await cursor.to_list(length=200)
    mentions = find_entity_mentions(done_jobs, norm_type, norm_val)
    return EntityMentionsResponse(type=norm_type, value=norm_val, mentions=mentions)


@private_router.get("/jobs/{job_id}/chapters/{chapter_id}/related", response_model=RelatedChaptersResponse)
async def get_related_chapters(
    job_id: str,
    chapter_id: str,
    limit: int = Query(5, ge=1, le=20),
    min_score: float = Query(0.30, ge=0.0, le=1.0),
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> RelatedChaptersResponse:
    """Return semantically similar chapters from the authenticated user's OTHER recordings."""
    job = await require_job_role(job_id, current_user)

    chapters = ensure_chapter_ids(job.get("chapters") or [])
    target_ch = next((c for c in chapters if c["chapter_id"] == chapter_id), None)
    if target_ch is None:
        raise HTTPException(status_code=404, detail="Chapter not found.")

    db = get_database()
    cursor = db["jobs"].find(
        {"status": "done", "user_id": current_user["user_id"], "job_id": {"$ne": job_id}},
        {"_id": 0, "job_id": 1, "filename": 1, "title": 1, "chapters": 1},
    )
    other_jobs = await cursor.to_list(length=150)
    related = find_related_chapters(
        job_id,
        target_ch,
        other_jobs,
        top_n=limit,
        min_score=min_score,
    )
    return RelatedChaptersResponse(job_id=job_id, chapter_id=chapter_id, related=related)


@private_router.get("/vocabulary", response_model=VocabularyListResponse)
async def list_user_vocabulary(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> VocabularyListResponse:
    """List custom ASR vocabulary terms for the current user."""
    terms = await list_vocabulary_terms(current_user["user_id"])
    return VocabularyListResponse(terms=[VocabularyItemResponse(**t) for t in terms])


@private_router.post("/vocabulary", response_model=VocabularyItemResponse, status_code=status.HTTP_201_CREATED)
async def create_user_vocabulary_term(
    payload: VocabularyCreateRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> VocabularyItemResponse:
    """Add a custom ASR vocabulary term for the current user."""
    cleaned = payload.term.strip()
    if not cleaned:
        raise HTTPException(status_code=422, detail="Vocabulary term cannot be empty.")
    if len(cleaned) > 120:
        raise HTTPException(status_code=422, detail="Vocabulary term cannot exceed 120 characters.")
    doc = await add_vocabulary_term(current_user["user_id"], cleaned, category=payload.category)
    return VocabularyItemResponse(**doc)


@private_router.put("/vocabulary/{term_id}", response_model=VocabularyItemResponse)
async def update_user_vocabulary_term(
    term_id: str,
    payload: VocabularyUpdateRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> VocabularyItemResponse:
    """Update a user-owned custom vocabulary term."""
    cleaned = payload.term.strip()
    if not cleaned:
        raise HTTPException(status_code=422, detail="Vocabulary term cannot be empty.")
    updated = await update_vocabulary_term(
        current_user["user_id"],
        term_id,
        cleaned,
        category=payload.category,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Vocabulary term not found.")
    return VocabularyItemResponse(**updated)


@private_router.delete("/vocabulary/{term_id}")
async def delete_user_vocabulary_term(
    term_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Delete a user-owned custom vocabulary term."""
    deleted = await delete_vocabulary_term(current_user["user_id"], term_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Vocabulary term not found.")
    return {"status": "ok", "term_id": term_id}


@private_router.get("/jobs/{job_id}/summary", response_model=SummaryVariantResponse)
async def get_job_summary_variant(
    job_id: str,
    length: SummaryLength = "tldr",
    lang: str = Query("en", min_length=2, max_length=16),
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> SummaryVariantResponse:
    """Return a cached or generated (`tldr | bullets | detailed`) summary with optional translation."""
    job = await require_job_role(job_id, current_user)
    if job.get("status") != "done":
        raise HTTPException(status_code=409, detail="Recording is not yet finished processing.")

    norm_lang = lang.strip().lower()
    cache_key = f"{length}:{norm_lang}"
    cached_map = job.get("summary_variants") or {}
    if cache_key in cached_map and isinstance(cached_map[cache_key], dict):
        return SummaryVariantResponse(**cached_map[cache_key], cached=True)

    variant = generate_summary_variant(job, length=length, lang=norm_lang)
    await update_job_summary_variant(job_id, cache_key, variant)
    return SummaryVariantResponse(**variant, cached=False)


@private_router.post("/jobs/{job_id}/clips")
async def export_job_clip(
    job_id: str,
    payload: ClipRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Extract a bounded audio/video clip (`[start, end]`, max 10 min) for an owned recording."""
    job = await require_job_role(job_id, current_user)
    if job.get("status") != "done":
        raise HTTPException(status_code=409, detail="Recording is not finished processing yet.")

    source_path = get_audio_path(job_id, job["original_path"])
    if not source_path.exists():
        raise HTTPException(status_code=404, detail="Media file not found on disk.")

    try:
        clip_bytes, media_type, ext = extract_media_clip(
            source_path,
            start=payload.start,
            end=payload.end,
            fmt=payload.format,
            source_filename=job.get("filename"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    base = (job.get("title") or job.get("filename") or "clip").rsplit(".", 1)[0]
    safe = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in base).strip("_") or "clip"
    return Response(
        content=clip_bytes,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{safe}_{int(payload.start)}s_{int(payload.end)}s.{ext}"',
        },
    )


@private_router.post("/playlists", response_model=PlaylistResponse, status_code=status.HTTP_201_CREATED)
async def build_topic_playlist(
    payload: CreatePlaylistRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> PlaylistResponse:
    """Create a cross-recording ordered chapter clip playlist from semantic search."""
    q = payload.query.strip()
    if not q:
        raise HTTPException(status_code=422, detail="Playlist search query cannot be empty.")

    db = get_database()
    cursor = db["jobs"].find(
        {"status": "done", "user_id": current_user["user_id"]},
        {"_id": 0, "job_id": 1, "filename": 1, "title": 1, "chapters": 1, "transcript": 1, "duration": 1},
    )
    done_jobs = await cursor.to_list(length=150)
    jobs_by_id = {j["job_id"]: j for j in done_jobs}

    matches = search_all_recordings(q, done_jobs, top_k=max(1, min(payload.limit * 3, 40)))
    seen_ch: set[tuple[str, str]] = set()
    clips: list[dict] = []

    for m in matches:
        jid = m["job_id"]
        job = jobs_by_id.get(jid)
        if not job:
            continue
        chapters = ensure_chapter_ids(job.get("chapters") or [])
        cid = m.get("chapter_id")
        target_ch = next((c for c in chapters if c["chapter_id"] == cid), None)
        if target_ch is None and chapters:
            ts = float(m.get("timestamp") or 0.0)
            target_ch = next((c for c in chapters if c["start"] <= ts <= c["end"]), chapters[0])
        if target_ch is None:
            continue
        dedupe_key = (jid, target_ch["chapter_id"])
        if dedupe_key in seen_ch:
            continue
        seen_ch.add(dedupe_key)

        raw_fn = (job.get("filename") or "").lower()
        media_type = "video" if raw_fn.endswith((".mp4", ".mov", ".mkv", ".webm", ".avi")) else "audio"
        start_t = float(target_ch["start"])
        end_t = float(target_ch["end"])
        if end_t <= start_t:
            end_t = start_t + 10.0

        clips.append({
            "job_id": jid,
            "recording_title": m.get("recording_title") or m.get("title") or "Recording",
            "chapter_id": target_ch["chapter_id"],
            "chapter_title": target_ch.get("title") or m.get("chapter_title") or "Chapter",
            "start": start_t,
            "end": end_t,
            "time_formatted": m.get("time_formatted") or "00:00",
            "snippet": m.get("snippet") or target_ch.get("summary") or "",
            "media_type": media_type,
            "score": float(m.get("score") or 0.0),
        })
        if len(clips) >= payload.limit:
            break

    playlist_title = (payload.title or "").strip() or f"Topic Mix: {q[:60]}"
    created = await create_playlist(current_user["user_id"], q, playlist_title, clips)
    return PlaylistResponse(**created)


@private_router.get("/playlists", response_model=PlaylistListResponse)
async def get_user_playlists(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> PlaylistListResponse:
    """List saved topic playlists for the current user."""
    items = await list_playlists(current_user["user_id"])
    return PlaylistListResponse(playlists=[PlaylistResponse(**p) for p in items])


@private_router.get("/playlists/{playlist_id}", response_model=PlaylistResponse)
async def get_user_playlist_detail(
    playlist_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> PlaylistResponse:
    """Retrieve a single user-owned topic playlist."""
    item = await get_playlist(current_user["user_id"], playlist_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Playlist not found.")
    return PlaylistResponse(**item)


@private_router.delete("/playlists/{playlist_id}")
async def remove_user_playlist(
    playlist_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
):
    """Delete a user-owned topic playlist."""
    deleted = await delete_playlist(current_user["user_id"], playlist_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Playlist not found.")
    return {"status": "ok", "playlist_id": playlist_id}


@private_router.post("/compare", response_model=CompareResponse)
async def compare_two_recordings(
    payload: CompareRequest,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> CompareResponse:
    """Compare two owned completed recordings across shared/unique topics and aligned chapters."""
    id_a = payload.a.strip()
    id_b = payload.b.strip()
    if not id_a or not id_b or id_a == id_b:
        raise HTTPException(status_code=422, detail="Provide two distinct recording IDs to compare.")

    job_a = await require_job_role(id_a, current_user)
    job_b = await require_job_role(id_b, current_user)

    if job_a.get("status") != "done" or job_b.get("status") != "done":
        raise HTTPException(status_code=409, detail="Both recordings must finish processing before comparison.")

    return CompareResponse(**compare_recordings(job_a, job_b))


# ── Phase 9: API Keys, Webhooks, RSS Subscriptions & Integrations ─────────────

@private_router.get("/api-keys", response_model=ApiKeyListResponse)
async def list_user_api_keys(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> ApiKeyListResponse:
    """List scoped API keys for the authenticated user (never includes key hashes or raw secrets)."""
    items = await list_api_keys(current_user["user_id"])
    return ApiKeyListResponse(api_keys=[ApiKeyItem(**k) for k in items])


@private_router.post("/api-keys", response_model=ApiKeyCreatedResponse, status_code=status.HTTP_201_CREATED)
async def create_user_api_key(
    payload: ApiKeyCreateRequest,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> ApiKeyCreatedResponse:
    """Generate a hashed API key (`read`/`write` scopes); raw token is shown once."""
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="API key name cannot be empty.")
    record, raw_key = await create_api_key(
        user_id=current_user["user_id"],
        name=clean_name,
        scopes=list(payload.scopes),
        rate_limit_per_min=payload.rate_limit_per_min,
    )
    audit_log("api_key.created", user_id=current_user["user_id"], key_id=record.get("key_id"), scopes=list(payload.scopes))
    return ApiKeyCreatedResponse(api_key=ApiKeyItem(**record), raw_key=raw_key)


@private_router.delete("/api-keys/{key_id}")
async def revoke_user_api_key(
    key_id: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
):
    """Revoke an owned API key immediately."""
    ok = await revoke_api_key(current_user["user_id"], key_id)
    if not ok:
        raise HTTPException(status_code=404, detail="API key not found or already revoked.")
    audit_log("api_key.revoked", user_id=current_user["user_id"], key_id=key_id)
    return {"status": "revoked", "key_id": key_id}


@private_router.get("/webhooks", response_model=WebhookListResponse)
async def list_user_webhooks(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> WebhookListResponse:
    """List webhook subscriptions for the current user."""
    items = await list_webhooks(current_user["user_id"])
    return WebhookListResponse(webhooks=[WebhookItem(**w) for w in items])


@private_router.post("/webhooks", response_model=WebhookCreatedResponse, status_code=status.HTTP_201_CREATED)
async def register_user_webhook(
    payload: WebhookCreateRequest,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> WebhookCreatedResponse:
    """Register an SSRF-validated webhook target for `job.completed` / `job.failed`."""
    validate_safe_remote_url(payload.url)
    record, secret_once = await create_webhook(
        user_id=current_user["user_id"],
        url=payload.url,
        events=list(payload.events),
        secret=payload.secret,
    )
    return WebhookCreatedResponse(webhook=WebhookItem(**record), signing_secret=secret_once)


@private_router.delete("/webhooks/{webhook_id}")
async def remove_user_webhook(
    webhook_id: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
):
    """Delete an owned webhook subscription."""
    ok = await delete_webhook(current_user["user_id"], webhook_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Webhook not found.")
    return {"status": "deleted", "webhook_id": webhook_id}


@private_router.get("/webhooks/{webhook_id}/deliveries", response_model=WebhookDeliveriesResponse)
async def get_webhook_deliveries(
    webhook_id: str,
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> WebhookDeliveriesResponse:
    """List delivery log attempts for an owned webhook."""
    hook = get_owned_resource_or_404(await get_webhook(webhook_id), current_user, label="Webhook")
    _ = hook
    items = await list_webhook_deliveries(current_user["user_id"], webhook_id)
    return WebhookDeliveriesResponse(deliveries=[WebhookDeliveryItem(**d) for d in items])


@private_router.post("/webhooks/{webhook_id}/test", response_model=WebhookDeliveryItem)
async def send_test_webhook_event(
    webhook_id: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> WebhookDeliveryItem:
    """Send a signed HMAC-SHA256 test webhook event immediately and record the delivery log."""
    check_rate_limit(f"webhook_test:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)
    hook = get_owned_resource_or_404(
        await get_webhook(webhook_id, include_secret=True),
        current_user,
        label="Webhook",
    )

    res = await deliver_single_webhook(
        hook,
        "job.completed",
        {
            "job_id": "test-webhook-event",
            "status": "done",
            "title": "EchoTag Webhook Connectivity Test",
            "test": True,
        },
        job_id="test-webhook-event",
        attempt=1,
    )
    items = await list_webhook_deliveries(current_user["user_id"], webhook_id, limit=5)
    matching = next((d for d in items if d["delivery_id"] == res["delivery_id"]), None)
    if matching:
        return WebhookDeliveryItem(**matching)
    return WebhookDeliveryItem(
        delivery_id=res["delivery_id"],
        webhook_id=webhook_id,
        user_id=current_user["user_id"],
        job_id="test-webhook-event",
        event="job.completed",
        status=res["status"],
        attempt=res["attempt"],
        http_status=res.get("http_status"),
        error=res.get("error"),
    )


@private_router.get("/subscriptions", response_model=SubscriptionListResponse)
async def get_rss_subscriptions(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> SubscriptionListResponse:
    """List Podcast RSS subscriptions belonging to the authenticated user."""
    items = await list_subscriptions(user_id=current_user["user_id"])
    return SubscriptionListResponse(
        subscriptions=[SubscriptionItem(**s) for s in items],
        watch_dir_enabled=bool((settings.WATCH_DIR or "").strip()),
    )


@private_router.post("/subscriptions", response_model=SubscriptionItem, status_code=status.HTTP_201_CREATED)
async def add_rss_subscription(
    payload: SubscriptionCreateRequest,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> SubscriptionItem:
    """Subscribe to an SSRF-validated podcast RSS feed with per-user feed caps."""
    uid = current_user["user_id"]
    current_count = await count_user_subscriptions(uid)
    if current_count >= settings.RSS_MAX_FEEDS_PER_USER:
        raise HTTPException(
            status_code=429,
            detail=f"Feed subscription limit reached (max {settings.RSS_MAX_FEEDS_PER_USER} feeds per user).",
        )
    validate_safe_remote_url(payload.feed_url)
    item = await create_subscription(
        user_id=uid,
        feed_url=payload.feed_url,
        title=payload.title,
        output_lens=payload.output_lens,
        auto_generate_lens=payload.auto_generate_lens,
    )
    return SubscriptionItem(**item)


@private_router.delete("/subscriptions/{sub_id}")
async def remove_rss_subscription(
    sub_id: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
):
    """Unsubscribe from an owned podcast RSS feed."""
    ok = await delete_subscription(current_user["user_id"], sub_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Subscription not found.")
    return {"status": "deleted", "sub_id": sub_id}


@private_router.post("/subscriptions/{sub_id}/check", response_model=SubscriptionCheckResponse)
async def check_rss_subscription_now(
    sub_id: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> SubscriptionCheckResponse:
    """Poll an owned podcast RSS subscription immediately ("Check now")."""
    check_rate_limit(f"rss_check:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)
    get_owned_resource_or_404(await get_subscription_raw(sub_id), current_user, label="Subscription")
    res = await check_rss_subscription(sub_id, enqueue_jobs=True)
    return SubscriptionCheckResponse(**res)


@private_router.get("/integrations", response_model=IntegrationSettingsResponse)
async def get_integrations_config(
    current_user: dict = Depends(require_current_user),  # noqa: B008
) -> IntegrationSettingsResponse:
    """Fetch user's integration preferences (secrets remain masked / never leaked)."""
    cfg = await get_user_integration_settings(current_user["user_id"], include_secrets=False)
    return IntegrationSettingsResponse(**cfg)


@private_router.put("/integrations", response_model=IntegrationSettingsResponse)
async def update_integrations_config(
    payload: IntegrationSettingsUpdateRequest,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> IntegrationSettingsResponse:
    """Update user's email/Slack/Notion preferences and write-only encrypted secrets."""
    if payload.slack_webhook_url and payload.slack_webhook_url.strip():
        validate_safe_remote_url(payload.slack_webhook_url.strip())
    if payload.email_to and payload.email_to.strip() and "@" not in payload.email_to:
        raise HTTPException(status_code=422, detail="Provide a valid email_to address.")
    updated = await upsert_user_integration_settings(
        current_user["user_id"],
        payload.model_dump(exclude_unset=True),
    )
    return IntegrationSettingsResponse(**updated)


@private_router.post("/integrations/test/{provider}", response_model=IntegrationActionResponse)
async def test_integration_provider(
    provider: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> IntegrationActionResponse:
    """Send a test notification/export to `email`, `slack`, or `notion`."""
    check_rate_limit(f"integration_test:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)
    prov = provider.strip().lower()
    if prov not in ("email", "slack", "notion"):
        raise HTTPException(status_code=422, detail="Provider must be 'email', 'slack', or 'notion'.")

    cfg = await get_user_integration_settings(current_user["user_id"], include_secrets=True)
    if prov == "email":
        recipient = cfg.get("email_to") or current_user.get("email") or ""
        res = send_smtp_email(
            recipient,
            "EchoTag Integration Test",
            "Your EchoTag SMTP email digest integration is configured and working.",
        )
        return IntegrationActionResponse(**res, detail=f"Test email sent to {recipient}")

    if prov == "slack":
        res = await send_slack_message(
            cfg.get("slack_webhook_url") or "",
            "EchoTag Integration Test",
            "Your EchoTag Slack notification webhook is connected.",
        )
        return IntegrationActionResponse(**res, detail="Test Slack notification delivered")

    res = await export_markdown_to_notion(
        cfg.get("notion_token") or "",
        cfg.get("notion_parent_page_id") or "",
        "EchoTag Integration Test",
        "# EchoTag Notion Connectivity Check\n\n- Verified Notion API export formatting.\n",
    )
    return IntegrationActionResponse(**res, detail="Test Notion page created")


@private_router.post("/jobs/{job_id}/integrations/{provider}", response_model=IntegrationActionResponse)
async def push_job_to_integration(
    job_id: str,
    provider: str,
    current_user: dict = Depends(require_non_demo_user),  # noqa: B008
) -> IntegrationActionResponse:
    """Export or send a finished recording summary to `email`, `slack`, or `notion`."""
    check_rate_limit(f"integration_push:{current_user['user_id']}", settings.LENS_RATE_LIMIT_PER_MIN)
    prov = provider.strip().lower()
    if prov not in ("email", "slack", "notion"):
        raise HTTPException(status_code=422, detail="Provider must be 'email', 'slack', or 'notion'.")

    job = await require_job_owner(job_id, current_user)
    if job.get("status") != "done":
        raise HTTPException(status_code=409, detail="Recording must finish processing before exporting.")

    if prov == "email":
        res = await send_job_email_digest(
            current_user["user_id"],
            job,
            recipient_override=current_user.get("email"),
        )
        return IntegrationActionResponse(**res, detail="Digest sent via SMTP")
    if prov == "slack":
        res = await send_job_to_slack(current_user["user_id"], job)
        return IntegrationActionResponse(**res, detail="Summary posted to Slack")

    res = await export_job_to_notion(current_user["user_id"], job)
    return IntegrationActionResponse(**res, detail="Exported structured blocks to Notion")


# ── Phase 10: Live WebSocket Streaming Capture (/ws/live) ─────────────────────

async def _authenticate_ws_user(websocket: WebSocket) -> dict | None:
    """
    Authenticate a Live WebSocket via single-use `st_` `stream_token` query param,
    `Authorization: Bearer` header, or `X-API-Key` header (`write` scope).
    Long-lived JWTs in `?token=` URL parameters are strictly rejected.
    """
    if websocket.query_params.get("token") is not None or websocket.query_params.get("api_key") is not None:
        return None

    stream_token = websocket.query_params.get("stream_token")
    if stream_token:
        st_doc = await validate_stream_token(stream_token, expected_scope="ws_live")
        if not st_doc:
            return None
        return await get_user_by_id(st_doc["user_id"])

    auth_hdr = websocket.headers.get("authorization") or ""
    if auth_hdr.lower().startswith("bearer "):
        payload = decode_access_token(auth_hdr[7:].strip())
        if payload and "sub" in payload:
            user = await get_user_by_id(payload["sub"])
            if user:
                return user

    raw_key = websocket.headers.get("x-api-key")
    if raw_key:
        try:
            key_user = await authenticate_api_key(raw_key)
        except HTTPException:
            return None
        if key_user and "write" in (key_user.get("_api_key_scopes") or []):
            return key_user
    return None


async def _finalize_live_wav_job(
    pcm_bytes: bytes,
    user_id: str,
    sample_rate: int,
    output_lens: str,
    title: str | None,
) -> tuple[str, float]:
    job_id = str(uuid.uuid4())
    dest = (settings.UPLOAD_DIR / job_id).resolve() / "original.wav"
    write_pcm_to_wav(pcm_bytes, dest, sample_rate=sample_rate)
    validate_media_with_ffprobe(dest)
    file_hash = hashlib.sha256(dest.read_bytes()).hexdigest()
    rel_path = dest.name
    lens = output_lens if output_lens in ("overview", "study", "meeting", "podcast") else "overview"
    clean_title = (title or "").strip() or "Live Capture"
    options = {
        "output_lens": lens,
        "generate_lens_now": lens != "overview",
        "enable_chaptering": True,
        "enable_fillers": True,
        "live_capture": True,
    }
    doc = _new_job_doc(
        job_id=job_id,
        filename=f"{clean_title[:60]}.wav",
        original_path=rel_path,
        file_hash=file_hash,
        user_id=user_id,
        options=options,
        title=clean_title[:140],
    )
    await get_database()["jobs"].insert_one(doc)
    _dispatch_task(job_id)
    duration_s = round(len(pcm_bytes) / max(1, sample_rate * 2), 2)
    return job_id, duration_s


@stream_router.websocket("/ws/live")
async def live_capture_websocket(websocket: WebSocket):
    """
    Live 16kHz PCM audio streaming endpoint.
    Accepts binary Int16 PCM frames, runs rolling VAD + Whisper (`tiny`/`base`),
    streams partial/final caption JSON events, and queues a normal job on stop.
    """
    user = await _authenticate_ws_user(websocket)
    if not user:
        await websocket.close(code=4401, reason="Authentication required.")
        return

    user_id = user["user_id"]
    allowed, active_cnt = acquire_live_session(user_id)
    if not allowed:
        await websocket.close(
            code=4429,
            reason=f"Concurrent live capture limit ({settings.LIVE_MAX_CONCURRENT_SESSIONS}) exceeded.",
        )
        return

    await websocket.accept()
    sample_rate = max(8000, int(settings.LIVE_SAMPLE_RATE))
    max_total_bytes = max(1, int(settings.LIVE_MAX_DURATION_S)) * sample_rate * 2
    step_bytes = max(3200, int(float(settings.LIVE_CHUNK_STEP_S) * sample_rate * 2))
    silence_flush_bytes = int(1.2 * sample_rate * 2)

    full_pcm = bytearray()
    utterance_pcm = bytearray()
    utterance_start_s = 0.0
    last_transcribe_len = 0
    silence_run_bytes = 0
    output_lens = "overview"
    session_title = ""
    saved_job_id: str | None = None

    try:
        await websocket.send_json({
            "type": "ready",
            "sample_rate": sample_rate,
            "max_duration_s": settings.LIVE_MAX_DURATION_S,
            "active_sessions": active_cnt,
        })

        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break

            raw_bytes = msg.get("bytes")
            if raw_bytes:
                remaining = max_total_bytes - len(full_pcm)
                if remaining <= 0:
                    await websocket.send_json({
                        "type": "limit_reached",
                        "max_duration_s": settings.LIVE_MAX_DURATION_S,
                    })
                    if saved_job_id is None and len(full_pcm) > 0:
                        saved_job_id, dur = await _finalize_live_wav_job(
                            bytes(full_pcm), user_id, sample_rate, output_lens, session_title
                        )
                        await websocket.send_json({"type": "saved", "job_id": saved_job_id, "duration": dur})
                    break

                chunk = raw_bytes[:remaining]
                full_pcm.extend(chunk)
                elapsed_s = len(full_pcm) / (sample_rate * 2)

                if is_speech_chunk(chunk):
                    utterance_pcm.extend(chunk)
                    silence_run_bytes = 0
                else:
                    silence_run_bytes += len(chunk)
                    if utterance_pcm:
                        utterance_pcm.extend(chunk)

                if len(utterance_pcm) - last_transcribe_len >= step_bytes:
                    last_transcribe_len = len(utterance_pcm)
                    try:
                        text = await asyncio.to_thread(transcribe_pcm_window, bytes(utterance_pcm), sample_rate)
                    except Exception as tr_exc:  # noqa: BLE001
                        text = ""
                        await websocket.send_json({"type": "warning", "detail": str(tr_exc)})

                    should_finalize = (silence_run_bytes >= silence_flush_bytes) or (
                        len(utterance_pcm) >= 12 * sample_rate * 2
                    )
                    if should_finalize:
                        if text:
                            await websocket.send_json({
                                "type": "final",
                                "text": text,
                                "start": round(utterance_start_s, 2),
                                "end": round(elapsed_s, 2),
                            })
                        utterance_pcm.clear()
                        last_transcribe_len = 0
                        silence_run_bytes = 0
                        utterance_start_s = elapsed_s
                    elif text:
                        await websocket.send_json({
                            "type": "partial",
                            "text": text,
                            "start": round(utterance_start_s, 2),
                            "end": round(elapsed_s, 2),
                        })

                if len(full_pcm) >= max_total_bytes:
                    await websocket.send_json({
                        "type": "limit_reached",
                        "max_duration_s": settings.LIVE_MAX_DURATION_S,
                    })
                    if saved_job_id is None:
                        saved_job_id, dur = await _finalize_live_wav_job(
                            bytes(full_pcm), user_id, sample_rate, output_lens, session_title
                        )
                        await websocket.send_json({"type": "saved", "job_id": saved_job_id, "duration": dur})
                    break

            raw_text = msg.get("text")
            if raw_text:
                try:
                    cmd = json.loads(raw_text)
                except json.JSONDecodeError:
                    cmd = {}
                cmd_type = cmd.get("type")
                if cmd_type == "config":
                    req_lens = cmd.get("output_lens")
                    if req_lens in ("overview", "study", "meeting", "podcast"):
                        output_lens = req_lens
                    if cmd.get("title"):
                        session_title = str(cmd["title"])
                    await websocket.send_json({"type": "configured", "output_lens": output_lens})
                elif cmd_type == "stop":
                    if utterance_pcm:
                        try:
                            tail_text = await asyncio.to_thread(transcribe_pcm_window, bytes(utterance_pcm), sample_rate)
                        except Exception:  # noqa: BLE001
                            tail_text = ""
                        if tail_text:
                            elapsed_s = len(full_pcm) / (sample_rate * 2)
                            await websocket.send_json({
                                "type": "final",
                                "text": tail_text,
                                "start": round(utterance_start_s, 2),
                                "end": round(elapsed_s, 2),
                            })
                    should_save = cmd.get("save", True)
                    if should_save and saved_job_id is None and len(full_pcm) > 0:
                        saved_job_id, dur = await _finalize_live_wav_job(
                            bytes(full_pcm), user_id, sample_rate, output_lens, session_title
                        )
                        await websocket.send_json({"type": "saved", "job_id": saved_job_id, "duration": dur})
                    else:
                        await websocket.send_json({"type": "stopped", "saved": False})
                    break
    except WebSocketDisconnect:
        pass
    finally:
        release_live_session(user_id)


router.include_router(public_router)
router.include_router(stream_router)
router.include_router(private_router)


