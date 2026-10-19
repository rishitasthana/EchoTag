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
import sys
from pathlib import Path

# Ensure the backend root (parent of 'pipeline/') is on sys.path so that
# `import pipeline.*` works regardless of the cwd Celery is launched from.
# Uses __file__ (absolute) so this is immune to CWD changes.
_backend_root = Path(__file__).resolve().parents[2]  # .../backend/
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

# Absolute uploads root — avoids CWD-relative Path("uploads") ambiguity.
_uploads_root = _backend_root / "uploads"

from app.worker.celery_app import celery_app


def _run_async(coro):
    """Run an async coroutine from a synchronous Celery task or background thread."""
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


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
    from app.models.job import (
        get_job,
        update_highlight_path,
        update_job_language,
        update_job_results,
        update_job_status,
        update_job_transcript,
    )

    current_stage = "initialization"
    try:
        # ── Load job to get the original audio path ────────────────────────────
        job = _run_async(get_job(job_id))
        if job is None:
            raise ValueError(f"Job {job_id} not found in MongoDB.")

        original_path = _uploads_root / job_id / job["original_path"]

        # ── Stage 0.5: Audio Normalisation ────────────────────────────────────
        current_stage = "normalization"
        _run_async(update_job_status(job_id, "transcribing"))  # first visible status
        from pipeline.audio_normalizer import AudioTooLongError, normalize
        try:
            normalized_path = normalize(original_path, job_id)
        except AudioTooLongError as e:
            _run_async(update_job_status(job_id, "failed", error=str(e), failed_stage="normalization"))
            return {"job_id": job_id, "status": "failed"}

        # ── Stage 1: Transcription ─────────────────────────────────────────────
        current_stage = "transcription"
        from pipeline.transcription import transcribe
        options = job.get("options") or {}
        model_size = options.get("whisper_model") or "small"
        task = options.get("task", "transcribe")
        # transcribe() returns TranscriptionResult with segments, words, language, language_probability
        tr_res = transcribe(normalized_path, model_size=model_size, task=task)
        segments, words = tr_res.segments, tr_res.words
        detected_lang = getattr(tr_res, "language", "en")
        detected_prob = getattr(tr_res, "language_probability", 1.0)
        _run_async(update_job_language(job_id, detected_lang, detected_prob))

        # ── Stage 1b: Sentence Splitting & Speaker Turn Detection ──────────────
        current_stage = "speaker_tagging"
        from pipeline.sentence_splitter import split_into_sentences
        sentences = split_into_sentences(segments)

        enable_speakers = options.get("enable_diarization", True) and options.get("enable_speaker_turns", True)
        if enable_speakers:
            from pipeline.speaker_tagger import tag_speakers
            sentences = tag_speakers(sentences)
        else:
            for s in sentences:
                s["speaker"] = "Speaker 1"

        # Persist sentence-level transcript to MongoDB
        _run_async(update_job_transcript(job_id, sentences))

        # ── Stage 2: Semantic Segmentation ────────────────────────────────────
        current_stage = "segmentation"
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
        _run_async(update_job_status(job_id, "summarizing"))
        from pipeline.summarization import extract_tags, summarize

        full_text = " ".join(s.get("text", "") for s in sentences)
        tags = extract_tags(full_text)

        action_items: list[dict] = []
        for i, ch in enumerate(chapters):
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
        from pipeline.highlight_clip import generate_highlight_clip
        highlight_filename = generate_highlight_clip(
            job_id, chapters, sentences,
        )
        if highlight_filename:
            _run_async(update_highlight_path(job_id, highlight_filename))

        # ── Stage 5b: Persist All Results ─────────────────────────────────────
        current_stage = "persistence"
        _run_async(update_job_results(
            job_id,
            chapters=chapters,
            filler_timestamps=filler_timestamps,
            dead_air_timestamps=dead_air_timestamps,
            tags=tags,
            action_items=action_items,
        ))
        _run_async(update_job_status(job_id, "done"))

        print(f"[tasks] Job {job_id} completed successfully.")
        return {"job_id": job_id, "status": "done"}

    except Exception as exc:
        # ── Global error handler ───────────────────────────────────────────────
        # Jobs never fail silently. The error and failing stage are recorded.
        error_msg = f"{type(exc).__name__}: {exc}"
        print(f"[tasks] Job {job_id} FAILED at stage '{current_stage}': {error_msg}")
        _run_async(update_job_status(job_id, "failed", error=error_msg, failed_stage=current_stage))

        # Retry on transient errors (connection issues, timeouts)
        if isinstance(exc, (ConnectionError, TimeoutError, OSError)):
            raise self.retry(exc=exc)

        raise  # Re-raise so Celery records the task as FAILURE
