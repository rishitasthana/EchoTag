"""
EchoTag — Recognise the speakers of a recording that was already transcribed.

Runs in a background thread. `speaker_detection` on the job document says how it is going:
{"status": "running" | "done" | "failed", "progress": 0..1, "error": str | None}
"""
from __future__ import annotations

import asyncio
import contextlib
import threading
import time

from app.core.config import settings
from app.core.database import close_client_for_loop, get_database
from app.models.job import STALE_PASSAGES, get_job

# One at a time: each uses several processor cores.
_one_at_a_time = threading.Lock()


async def _set_state(job_id: str, **state) -> None:
    await get_database()["jobs"].update_one({"job_id": job_id}, {"$set": {"speaker_detection": state}})


async def claim(job_id: str) -> bool:
    """Mark detection as running. False if it already is, so a double click doesn't start it twice."""
    result = await get_database()["jobs"].update_one(
        {"job_id": job_id, "speaker_detection.status": {"$ne": "running"}},
        {"$set": {"speaker_detection": {"status": "running", "progress": 0.0, "error": None}}},
    )
    return result.modified_count > 0


async def _detect(job_id: str, speakers: int | None) -> None:
    from app.core.storage import get_audio_path, get_normalized_path
    from pipeline.audio_normalizer import normalize
    from pipeline.sentiment import analyze_sentiment_timeline
    from pipeline.voice_speakers import label_by_voice

    job = await get_job(job_id)
    if not job:
        return
    wav = get_normalized_path(job_id)
    if not wav.exists():
        wav = await asyncio.to_thread(normalize, get_audio_path(job_id, job["original_path"]), job_id)

    loop = asyncio.get_running_loop()
    saved_at = 0.0

    def on_progress(fraction: float) -> None:
        nonlocal saved_at
        if time.monotonic() - saved_at >= 2:
            saved_at = time.monotonic()
            asyncio.run_coroutine_threadsafe(
                _set_state(job_id, status="running", progress=round(fraction, 3), error=None), loop
            )

    transcript = await asyncio.to_thread(label_by_voice, job.get("transcript") or [], wav, speakers, on_progress)
    names = list(dict.fromkeys(s["speaker"] for s in transcript))
    # Matches only if nobody edited the transcript meanwhile, so that no correction is lost.
    result = await get_database()["jobs"].update_one(
        {"job_id": job_id, "rag_rev": job.get("rag_rev")},
        {
            "$set": {
                "transcript": transcript,
                "speakers": names,
                "speakers_count": len(names),
                "speaker_map": {},
                "diarization_mode": "voice",
                "diarization_notice": None,
                "sentiment_timeline": analyze_sentiment_timeline(transcript, duration=float(job.get("duration") or 0.0)),
                "speaker_detection": {"status": "done", "progress": 1.0, "error": None},
            },
            **STALE_PASSAGES,
        },
    )
    if not result.matched_count:
        raise RuntimeError("The transcript was edited in the meantime. Please try again.")


def _run(job_id: str, speakers: int | None) -> None:
    async def work() -> None:
        try:
            await _detect(job_id, speakers)
        except Exception as exc:  # noqa: BLE001
            print(f"[speaker_detection] {job_id} failed: {type(exc).__name__}: {exc}")
            # Only our own message is worth showing. Others can contain file paths.
            message = str(exc) if isinstance(exc, RuntimeError) else "The speakers could not be recognised."
            with contextlib.suppress(Exception):
                await _set_state(job_id, status="failed", progress=0.0, error=message)

    loop = asyncio.new_event_loop()
    try:
        with _one_at_a_time:
            loop.run_until_complete(work())
    finally:
        close_client_for_loop(loop)
        loop.close()


def start(job_id: str, speakers: int | None) -> None:
    threading.Thread(target=_run, args=(job_id, speakers), daemon=True).start()


async def fail_interrupted() -> None:
    """After a restart no detection is running any more."""
    await get_database()["jobs"].update_many(
        {"speaker_detection.status": "running"},
        {"$set": {"speaker_detection": {
            "status": "failed", "progress": 0.0, "error": "The server restarted. Please try again.",
        }}},
    )


def model_missing_message() -> str:
    return f"The voice model is not installed ({settings.SPEAKER_MODEL_PATH.name}). Run: python -m scripts.download_speaker_model"
