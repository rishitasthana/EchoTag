"""
EchoTag — Celery pipeline task (all stages wired).

Pipeline sequence:
  0.5  Audio normalisation (ffmpeg → 16 kHz mono WAV)
  1    Transcription (faster-whisper small, CPU int8)
  1b   Sentence splitting (nltk.sent_tokenize + timestamp interpolation)
  2    Semantic segmentation (all-MiniLM-L6-v2, adaptive threshold)
  3    Summarization (distilbart-cnn-12-6 per chapter)
  4a   Filler word detection (regex on in-memory word timestamps)
  4b   Dead air detection (librosa)
  5a   Highlight clip generation (ffmpeg → most content-dense chapter)
  5b   MongoDB persistence with granular status updates

Error handling: any unhandled exception sets status='failed' and writes the
error message to MongoDB — tasks never fail silently.

Retry policy: transient errors (e.g. MongoDB connection drops, resource
exhaustion) are retried up to 3 times with exponential backoff.
"""
import asyncio
import contextlib
import sys
import time
from pathlib import Path

from celery.signals import worker_ready

# Ensure the backend root (parent of 'pipeline/') is on sys.path so that
# `import pipeline.*` works regardless of the cwd Celery is launched from.
# Uses __file__ (absolute) so this is immune to CWD changes.
_backend_root = Path(__file__).resolve().parents[2]  # .../backend/


def _ensure_backend_on_path() -> None:
    """Restore backend root to sys.path (immune to Celery cwd_in_path() cleanup)."""
    root_str = str(_backend_root)
    if root_str not in sys.path:
        sys.path.insert(0, root_str)


_ensure_backend_on_path()

from app.core.config import settings
from app.worker.celery_app import celery_app

# Absolute uploads root — avoids CWD-relative Path("uploads") ambiguity.
_uploads_root = (_backend_root / settings.UPLOAD_DIR).resolve()


def _run_async(coro):
    """Run an async coroutine from a synchronous Celery task or background thread."""
    from app.core.database import close_client_for_loop

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(coro)
    finally:
        close_client_for_loop(loop)
        loop.close()


def _finish_run(run, error: str | None = None) -> None:
    """Save how long a run took. Monitoring must never stop a recording from being processed."""
    from app.models.job_run import finish_run

    with contextlib.suppress(Exception):
        _run_async(finish_run(run.run_id, run.finished(error)))


@celery_app.task(
    bind=True,
    name="echotag.process_audio",
    max_retries=3,
    default_retry_delay=30,            # 30 seconds initial delay
    retry_backoff=True,                # exponential backoff: 30s, 60s, 120s
    retry_backoff_max=300,             # cap at 5 minutes
    retry_jitter=True,                 # randomize to avoid thundering herd
)
def process_audio_task(self, job_id: str) -> dict:
    """
    Full EchoTag processing pipeline.

    Args:
        job_id: UUID string identifying the job document in MongoDB.
    """
    _ensure_backend_on_path()
    from app.models.job import (
        get_job,
        update_highlight_path,
        update_job_language,
        update_job_results,
        update_job_status,
        update_job_transcript,
        update_transcription_progress,
    )
    from app.models.job_run import RunTimer, insert_run

    current_stage = "initialization"
    run: RunTimer | None = None
    try:
        # ── Load job to get the original audio path ────────────────────────────
        job = _run_async(get_job(job_id))
        if job is None:
            raise ValueError(f"Job {job_id} not found in MongoDB.")

        run = RunTimer(job)
        with contextlib.suppress(Exception):  # monitoring must never stop a recording from being processed
            _run_async(insert_run(run.started()))

        original_path = _uploads_root / job_id / job["original_path"]

        # ── Stage 0.5: Audio Normalisation ────────────────────────────────────
        current_stage = "normalization"
        run.stage(current_stage)
        _run_async(update_job_status(job_id, "transcribing"))  # first visible status
        from pipeline.audio_normalizer import AudioTooLongError, normalize
        try:
            normalized_path = normalize(original_path, job_id)
        except AudioTooLongError as e:
            _run_async(update_job_status(job_id, "failed", error=str(e), failed_stage="normalization"))
            _finish_run(run, error=str(e))
            return {"job_id": job_id, "status": "failed"}

        # ── Stage 1: Transcription ─────────────────────────────────────────────
        current_stage = "transcription"
        run.stage(current_stage)
        from pipeline.transcription import transcribe

        from app.models.vocabulary import list_vocabulary_terms

        options = job.get("options") or {}
        model_size = options.get("whisper_model") or settings.WHISPER_MODEL_SIZE
        task = options.get("task", "transcribe")
        run.model = model_size

        user_id = job.get("user_id")
        saved_vocab = _run_async(list_vocabulary_terms(user_id)) if user_id else []
        extra_terms = options.get("custom_terms") or []
        combined_terms = [t.get("term", "") for t in saved_vocab] + [str(t) for t in extra_terms]

        last_saved = 0.0

        def _save_progress(fraction: float) -> None:
            """Record how far transcription is, at most every 5 seconds."""
            nonlocal last_saved
            if time.monotonic() - last_saved >= 5:
                last_saved = time.monotonic()
                # Only a progress display, so a failed write must not stop the transcription.
                with contextlib.suppress(Exception):
                    _run_async(update_transcription_progress(job_id, fraction))

        # transcribe() returns TranscriptionResult with segments, words, language, language_probability, vocabulary_used
        tr_res = transcribe(
            normalized_path,
            model_size=model_size,
            task=task,
            custom_terms=combined_terms or None,
            on_progress=_save_progress,
        )
        segments, words = tr_res.segments, tr_res.words
        detected_lang = getattr(tr_res, "language", "en")
        detected_prob = getattr(tr_res, "language_probability", 1.0)
        vocabulary_used = list(getattr(tr_res, "vocabulary_used", []) or [])
        _run_async(update_job_language(job_id, detected_lang, detected_prob))

        # ── Stage 1b: Sentence Splitting & Speaker Turn Detection ──────────────
        current_stage = "speaker_tagging"
        run.stage(current_stage)
        from pipeline.sentence_splitter import split_into_sentences
        sentences = split_into_sentences(segments)

        enable_speakers = options.get("enable_diarization", True) and options.get("enable_speaker_turns", True)
        use_neural = bool(options.get("enable_neural_diarization", False))
        diarization_meta = {"mode": "speaker_turns", "label": "Speaker turns", "notice": None}
        if enable_speakers:
            from pipeline.speaker_tagger import diarize_speakers

            sentences, diarization_meta = diarize_speakers(
                sentences,
                audio_path=normalized_path,
                use_pyannote=use_neural,
            )
        else:
            for s in sentences:
                s["speaker"] = "Speaker 1"

        # Persist sentence-level transcript to MongoDB
        _run_async(update_job_transcript(job_id, sentences))

        # ── Stage 2: Semantic Segmentation ────────────────────────────────────
        current_stage = "segmentation"
        run.stage(current_stage)
        _run_async(update_job_status(job_id, "segmenting"))
        enable_chapters = options.get("enable_chaptering", True)
        if enable_chapters:
            from pipeline.segmentation import segment
            chapters = segment(sentences)
        else:
            # Single chapter covering entire duration
            dur = sentences[-1]["end"] if sentences else 0.0
            chapters = [{
                "start": 0.0,
                "end": dur,
                "text": " ".join(s.get("text", "") for s in sentences),
                "title": "Full Recording",
                "summary": "",
            }]

        # ── Stage 3: Summarization, AI Smart Tags & Action Items ──────────────
        current_stage = "summarization"
        run.stage(current_stage)
        _run_async(update_job_status(job_id, "summarizing"))
        from pipeline.summarization import extract_tags, summarize

        full_text = " ".join(s.get("text", "") for s in sentences)
        tags = extract_tags(full_text)

        action_items: list[dict] = []
        for i, ch in enumerate(chapters):
            if not ch.get("chapter_id"):
                ch["chapter_id"] = f"ch-{i}"
            result = summarize(ch.get("text", ""))
            ch["title"] = result["title"]
            ch["summary"] = result["summary"]
            ch.pop("text", None)
            if ch.get("summary"):
                action_items.append({
                    "id": f"act-{i+1}",
                    "task": f"Review findings for {ch['title']}",
                    "owner": sentences[0].get("speaker", "Team") if sentences else "Team",
                    "completed": False,
                    "done": False,
                })

        # ── Stage 4a: Filler Word Detection ───────────────────────────────────
        current_stage = "audio_analysis"
        run.stage(current_stage)
        enable_fillers = options.get("enable_fillers", True)
        if enable_fillers:
            from pipeline.filler_detection import detect_fillers
            filler_timestamps = detect_fillers(words)
            from pipeline.dead_air import detect_dead_air
            dead_air_timestamps = detect_dead_air(normalized_path)
        else:
            filler_timestamps = []
            dead_air_timestamps = []

        # ── Stage 5a: Highlight Clip Generation ───────────────────────────────
        current_stage = "highlight_generation"
        run.stage(current_stage)
        from pipeline.highlight_clip import generate_highlight_clip
        highlight_filename = generate_highlight_clip(
            job_id, chapters, sentences,
        )
        if highlight_filename:
            _run_async(update_highlight_path(job_id, highlight_filename))

        # ── Stage 5b: Chapter Thumbnails, Density, Entities, Embeddings & Lens ─
        current_stage = "lens_generation"
        run.stage(current_stage)
        from pipeline.density import compute_density_series
        from pipeline.embeddings import compute_embeddings
        from pipeline.entities import extract_chapter_entities
        from pipeline.lens_heuristic import (
            build_overview_lens,
            generate_lens_output,
            infer_suggested_lens,
        )
        from pipeline.sentiment import analyze_sentiment_timeline
        from pipeline.thumbnails import generate_chapter_thumbnails

        chapters = generate_chapter_thumbnails(
            job_id,
            chapters,
            original_filename=job.get("filename"),
            original_rel_path=job.get("original_path"),
        )
        chapters, _entity_engine = extract_chapter_entities(chapters, sentences)
        density_series = compute_density_series(chapters, sentences)
        sentiment_timeline = analyze_sentiment_timeline(
            sentences,
            duration=float(sentences[-1]["end"]) if sentences else 0.0,
        )
        try:
            # Chapters only: nothing reads sentence embeddings, and a few thousand of them would push
            # a long recording past MongoDB's 16 MB limit for one document.
            _, chapters = compute_embeddings([], chapters)
        except Exception as emb_exc:  # noqa: BLE001
            print(f"[tasks] Embeddings generation skipped ({emb_exc})")

        total_dur = float(sentences[-1]["end"]) if sentences else 0.0
        suggested_lens = infer_suggested_lens(sentences, chapters, duration=total_dur)
        requested_lens = options.get("output_lens")
        active_lens = requested_lens if requested_lens in ("overview", "study", "meeting", "podcast") else "overview"

        synthetic_job = {
            "job_id": job_id,
            "filename": job.get("filename", ""),
            "title": job.get("title"),
            "language": detected_lang,
            "chapters": chapters,
            "transcript": sentences,
            "tags": tags,
            "action_items": action_items,
            "duration": total_dur,
        }
        overview_env = build_overview_lens(synthetic_job)
        lens_outputs: dict[str, dict] = {"overview": overview_env}
        study_guide: dict = {}

        if active_lens != "overview" or options.get("generate_lens_now"):
            gen_lens = active_lens if active_lens != "overview" else suggested_lens
            if gen_lens != "overview":
                gen_env = generate_lens_output(synthetic_job, gen_lens)
                lens_outputs[gen_lens] = gen_env
                if gen_lens == "study":
                    study_guide = gen_env.get("items") or {}

        exec_summary = (overview_env.get("items") or {}).get("summary")

        current_stage = "persistence"
        run.stage(current_stage)
        _run_async(update_job_results(
            job_id,
            chapters=chapters,
            filler_timestamps=filler_timestamps,
            dead_air_timestamps=dead_air_timestamps,
            tags=tags,
            action_items=action_items,
            study_guide=study_guide,
            summary=exec_summary,
            lens=active_lens,
            suggested_lens=suggested_lens,
            lens_outputs=lens_outputs,
            vocabulary_used=vocabulary_used,
            density_series=density_series,
            diarization_mode=diarization_meta.get("mode", "speaker_turns"),
            diarization_notice=diarization_meta.get("notice"),
            sentiment_timeline=sentiment_timeline,
            duration=total_dur,
        ))
        _run_async(update_job_status(job_id, "done"))
        run.audio_seconds = total_dur
        _finish_run(run)

        try:
            from app.services.library_index import index_recording

            _run_async(index_recording(job_id))
        except Exception as index_exc:  # noqa: BLE001
            # The first question that needs this recording builds its passages instead.
            print(f"[tasks] Library passages skipped for {job_id}: {index_exc}")

        user_id = job.get("user_id")
        if user_id:
            try:
                from app.services.webhooks import queue_or_deliver_job_webhooks

                _run_async(
                    queue_or_deliver_job_webhooks(
                        user_id,
                        "job.completed",
                        job_id,
                        {
                            "job_id": job_id,
                            "status": "done",
                            "filename": job.get("filename", ""),
                            "title": job.get("title") or job.get("filename", ""),
                            "lens": active_lens,
                            "chapters_count": len(chapters),
                            "duration": total_dur,
                        },
                        use_celery=True,
                    )
                )
            except Exception as hook_exc:  # noqa: BLE001
                print(f"[tasks] Webhook dispatch warning for {job_id}: {hook_exc}")

            try:
                from app.models.integration import get_user_integration_settings
                from app.services.integrations import (
                    send_job_email_digest,
                    send_job_to_slack,
                )

                cfg = _run_async(get_user_integration_settings(user_id, include_secrets=True))
                if cfg.get("email_enabled") and cfg.get("email_to") and cfg.get("smtp_configured"):
                    _run_async(send_job_email_digest(user_id, synthetic_job))
                if cfg.get("slack_enabled") and cfg.get("slack_webhook_url"):
                    _run_async(send_job_to_slack(user_id, synthetic_job))
            except Exception as int_exc:  # noqa: BLE001
                print(f"[tasks] Integration notification warning for {job_id}: {int_exc}")

        print(f"[tasks] Job {job_id} completed successfully.")
        return {"job_id": job_id, "status": "done"}

    except Exception as exc:
        # ── Global error handler ───────────────────────────────────────────────
        # Jobs never fail silently. The error and failing stage are recorded.
        error_msg = f"{type(exc).__name__}: {exc}"
        print(f"[tasks] Job {job_id} FAILED at stage '{current_stage}': {error_msg}")
        _run_async(update_job_status(job_id, "failed", error=error_msg, failed_stage=current_stage))
        if run and not run.is_finished:
            _finish_run(run, error=error_msg)

        try:
            from app.models.job import get_job as _get_job_for_hook
            from app.services.webhooks import queue_or_deliver_job_webhooks

            failed_job = _run_async(_get_job_for_hook(job_id))
            if failed_job and failed_job.get("user_id"):
                _run_async(
                    queue_or_deliver_job_webhooks(
                        failed_job["user_id"],
                        "job.failed",
                        job_id,
                        {
                            "job_id": job_id,
                            "status": "failed",
                            "failed_stage": current_stage,
                            "error": error_msg,
                        },
                        use_celery=True,
                    )
                )
        except Exception as hook_exc:  # noqa: BLE001
            print(f"[tasks] Failure webhook dispatch skipped for {job_id}: {hook_exc}")

        # Retry on transient errors (connection issues, timeouts)
        if isinstance(exc, (ConnectionError, TimeoutError, OSError)):
            raise self.retry(exc=exc)

        raise  # Re-raise so Celery records the task as FAILURE


@celery_app.task(
    name="echotag.deliver_webhook",
    bind=True,
    max_retries=3,
)
def deliver_webhook_task(
    self,
    webhook_id: str,
    event: str,
    payload_data: dict,
    job_id: str = "",
    delivery_id: str | None = None,
) -> dict:
    """Deliver a signed webhook with Celery exponential backoff retries (5s, 10s, 20s)."""
    _ensure_backend_on_path()
    from app.models.webhook import get_webhook
    from app.services.webhooks import deliver_single_webhook

    hook = _run_async(get_webhook(webhook_id, include_secret=True))
    if not hook or not hook.get("active", True):
        return {"status": "skipped", "reason": "webhook inactive or deleted"}

    attempt = int(getattr(self.request, "retries", 0)) + 1
    res = _run_async(
        deliver_single_webhook(
            hook,
            event,
            payload_data,
            job_id=job_id,
            attempt=attempt,
            delivery_id=delivery_id,
        )
    )
    if res.get("status") != "delivered" and attempt <= 3:
        countdown = 5 * (2 ** (attempt - 1))
        raise self.retry(
            exc=RuntimeError(res.get("error") or "Webhook delivery failed"),
            countdown=countdown,
        )
    return res


@celery_app.task(name="echotag.poll_rss_subscriptions")
def poll_rss_subscriptions_task() -> dict:
    """Celery Beat periodic RSS subscription checker."""
    _ensure_backend_on_path()
    from app.services.rss_feeds import poll_all_rss_subscriptions

    return _run_async(poll_all_rss_subscriptions())


@celery_app.task(name="echotag.poll_watch_dir")
def poll_watch_dir_task() -> dict:
    """Celery Beat optional folder ingestion poller (no-op unless WATCH_DIR is configured)."""
    _ensure_backend_on_path()
    from app.services.rss_feeds import poll_watch_directory

    return _run_async(poll_watch_directory())


async def recover_worker_interrupted_jobs() -> int:
    """Mark mid-flight processing jobs as failed on worker restart unless actively running elsewhere."""
    from app.core.database import get_database
    from app.models.job_run import fail_interrupted_runs

    active_job_ids: set[str] = set()
    with contextlib.suppress(Exception):
        inspector = celery_app.control.inspect(timeout=0.5)
        active_map = (inspector.active() or {}) if inspector else {}
        for task_list in active_map.values():
            for t in task_list or []:
                if t.get("name") == "echotag.process_audio":
                    t_args = t.get("args") or []
                    t_kwargs = t.get("kwargs") or {}
                    if isinstance(t_args, list | tuple) and t_args:
                        active_job_ids.add(str(t_args[0]))
                    elif isinstance(t_kwargs, dict) and t_kwargs.get("job_id"):
                        active_job_ids.add(str(t_kwargs["job_id"]))

    db = get_database()
    query: dict = {
        "status": {"$in": ["processing", "transcribing", "segmenting", "summarizing"]},
    }
    if active_job_ids:
        query["job_id"] = {"$nin": sorted(active_job_ids)}

    res = await db["jobs"].update_many(
        query,
        {
            "$set": {
                "status": "failed",
                "failed_stage": "worker_interrupted",
                "error": "Worker restarted while job was in progress. Click Retry to reprocess.",
            }
        },
    )
    await fail_interrupted_runs(except_job_ids=sorted(active_job_ids))
    return int(res.modified_count)


@worker_ready.connect
def _on_worker_ready(**_kwargs) -> None:
    """Run mid-flight orphan sweep when a Celery worker boots cleanly."""
    try:
        recovered = _run_async(recover_worker_interrupted_jobs())
        if recovered:
            print(f"[worker_ready] Marked {recovered} interrupted processing job(s) failed for Retry.")
    except Exception as exc:  # noqa: BLE001
        print(f"[worker_ready] Orphan recovery skipped: {exc}")
