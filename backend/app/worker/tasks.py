"""
EchoTag — Celery pipeline task (Stage 5: fully wired).

Pipeline sequence:
  0.5  Audio normalisation (ffmpeg → 16 kHz mono WAV)
  1    Transcription (faster-whisper small, CPU int8)
  1b   Sentence splitting (nltk.sent_tokenize + timestamp interpolation)
  2    Semantic segmentation (all-MiniLM-L6-v2, adaptive threshold)
  3    Summarization (distilbart-cnn-12-6 per chapter)
  4a   Filler word detection (regex on in-memory word timestamps)
  4b   Dead air detection (librosa)
  5    MongoDB persistence with granular status updates

Error handling: any unhandled exception sets status='failed' and writes the
error message to MongoDB — tasks never fail silently.
"""
import asyncio
from pathlib import Path

from app.worker.celery_app import celery_app


def _run_async(coro):
    """Run an async coroutine from a synchronous Celery task."""
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


@celery_app.task(bind=True, name="echotag.process_audio")
def process_audio_task(self, job_id: str) -> dict:
    """
    Full EchoTag processing pipeline.

    Args:
        job_id: UUID string identifying the job document in MongoDB.
    """
    from app.models.job import (
        get_job,
        update_job_status,
        update_job_transcript,
        update_job_results,
    )

    try:
        # ── Load job to get the original audio path ────────────────────────────
        job = _run_async(get_job(job_id))
        if job is None:
            raise ValueError(f"Job {job_id} not found in MongoDB.")

        original_path = Path("uploads") / job_id / job["original_path"]

        # ── Stage 0.5: Audio Normalisation ────────────────────────────────────
        _run_async(update_job_status(job_id, "transcribing"))  # first visible status
        from pipeline.audio_normalizer import normalize, AudioTooLongError
        try:
            normalized_path = normalize(original_path, job_id)
        except AudioTooLongError as e:
            _run_async(update_job_status(job_id, "failed", error=str(e)))
            return {"job_id": job_id, "status": "failed"}

        # ── Stage 1: Transcription ─────────────────────────────────────────────
        from pipeline.transcription import transcribe
        # transcribe() returns BOTH segments (to persist) AND words (in-memory only)
        segments, words = transcribe(normalized_path)

        # ── Stage 1b: Sentence Splitting ───────────────────────────────────────
        from pipeline.sentence_splitter import split_into_sentences
        sentences = split_into_sentences(segments)

        # Persist sentence-level transcript to MongoDB
        _run_async(update_job_transcript(job_id, sentences))

        # ── Stage 2: Semantic Segmentation ────────────────────────────────────
        _run_async(update_job_status(job_id, "segmenting"))
        from pipeline.segmentation import segment
        chapters = segment(sentences)

        # ── Stage 3: Summarization ────────────────────────────────────────────
        _run_async(update_job_status(job_id, "summarizing"))
        from pipeline.summarization import summarize
        for ch in chapters:
            result = summarize(ch.get("text", ""))
            ch["title"] = result["title"]
            ch["summary"] = result["summary"]
            # Strip the temp 'text' field — not part of the MongoDB schema
            ch.pop("text", None)

        # ── Stage 4a: Filler Word Detection ───────────────────────────────────
        # Uses in-memory `words` from Stage 1 — NOT re-read from MongoDB.
        # This preserves word-level timestamp precision.
        from pipeline.filler_detection import detect_fillers
        filler_timestamps = detect_fillers(words)

        # ── Stage 4b: Dead Air Detection ──────────────────────────────────────
        from pipeline.dead_air import detect_dead_air
        dead_air_timestamps = detect_dead_air(normalized_path)

        # ── Stage 5: Persist All Results ──────────────────────────────────────
        _run_async(update_job_results(
            job_id,
            chapters=chapters,
            filler_timestamps=filler_timestamps,
            dead_air_timestamps=dead_air_timestamps,
        ))
        _run_async(update_job_status(job_id, "done"))

        print(f"[tasks] Job {job_id} completed successfully.")
        return {"job_id": job_id, "status": "done"}

    except Exception as exc:
        # ── Global error handler ───────────────────────────────────────────────
        # Jobs never fail silently. The error is always written to MongoDB.
        error_msg = f"{type(exc).__name__}: {exc}"
        print(f"[tasks] Job {job_id} FAILED: {error_msg}")
        _run_async(update_job_status(job_id, "failed", error=error_msg))
        raise  # Re-raise so Celery records the task as FAILURE
