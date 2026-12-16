"""
EchoTag - Idempotent demo recording seeder.

Ensures the 1-click demo account always contains a real pre-processed recording
with playable WAV audio on disk, chapters, transcript, and generated lens outputs.
"""
from __future__ import annotations

import asyncio
import hashlib
import math
import secrets
import struct
import threading
import wave
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.config import settings
from app.core.database import get_database
from pipeline.density import compute_density_series
from pipeline.embeddings import compute_embeddings
from pipeline.entities import extract_chapter_entities
from pipeline.lens_heuristic import build_overview_lens, generate_lens_output
from pipeline.sentiment import analyze_sentiment_timeline
from pipeline.thumbnails import generate_chapter_thumbnails


def _write_playable_demo_wav(dest_path: Path, duration_s: float = 24.0, sample_rate: int = 16000) -> str:
    """Create a lightweight multi-harmonic WAV stream on disk and return its SHA-256 hash."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    total_frames = int(duration_s * sample_rate)
    freqs = (220.0, 277.18, 329.63)  # A major warm chord progression base

    with wave.open(str(dest_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)

        chunk_size = 4096
        for start_idx in range(0, total_frames, chunk_size):
            end_idx = min(total_frames, start_idx + chunk_size)
            buf = bytearray()
            for i in range(start_idx, end_idx):
                t = i / sample_rate
                envelope = 0.25 * (0.6 + 0.4 * math.sin(2.0 * math.pi * 0.5 * t))
                sample = sum(math.sin(2.0 * math.pi * f * t) for f in freqs) / len(freqs)
                pcm = max(-32767, min(32767, int(sample * envelope * 18000)))
                buf.extend(struct.pack("<h", pcm))
            wf.writeframes(bytes(buf))

    return hashlib.sha256(dest_path.read_bytes()).hexdigest()


async def ensure_demo_recording(user_id: str) -> dict[str, Any] | None:
    """Seed one complete pre-processed recording for `user_id` (and heal missing seeded audio on disk)."""
    db = get_database()
    existing_jobs = await (
        db["jobs"]
        .find({"user_id": user_id, "status": "done"}, {"_id": 0, "job_id": 1, "original_path": 1})
        .sort("created_at", -1)
        .to_list(length=5)
    )
    if existing_jobs:
        for job_row in existing_jobs:
            rel = job_row.get("original_path") or "original.wav"
            wav_file = settings.UPLOAD_DIR / job_row["job_id"] / rel
            if not wav_file.exists():
                await asyncio.to_thread(_write_playable_demo_wav, wav_file)
        return None

    job_id = f"demo-neural-systems-{user_id[:8]}"
    wav_path = settings.UPLOAD_DIR / job_id / "original.wav"

    transcript = [
        {
            "start": 0.0,
            "end": 4.2,
            "speaker": "Elena Vance",
            "text": (
                "Welcome to Neural Systems Briefing episode 48. Today Marcus Chen and I unpack "
                "how local voice AI pipelines stay under one hundred fifty milliseconds latency."
            ),
        },
        {
            "start": 4.4,
            "end": 8.4,
            "speaker": "Marcus Chen",
            "text": (
                "Thanks Elena. Normalizing uploaded recordings into sixteen kilohertz mono WAV frames "
                "cuts cold-start overhead before automatic speech recognition begins."
            ),
        },
        {
            "start": 8.6,
            "end": 13.0,
            "speaker": "Elena Vance",
            "text": (
                "We decided to cache INT8 quantized Faster-Whisper models in memory and run "
                "adaptive TextTiling over sentence embeddings for clean chapter transitions."
            ),
        },
        {
            "start": 13.2,
            "end": 18.2,
            "speaker": "Marcus Chen",
            "text": (
                "We agreed to ship the per-chapter grounded citation search first, and Elena will "
                "benchmark INT8 memory footprints before Friday."
            ),
        },
        {
            "start": 18.5,
            "end": 23.8,
            "speaker": "Elena Vance",
            "text": (
                "Listener takeaway: structured chapters, searchable transcripts, and focused study "
                "or meeting lenses turn every recording into reusable knowledge."
            ),
        },
    ]

    seed_chapters = [
        {
            "chapter_id": "ch-1",
            "start": 0.0,
            "end": 8.5,
            "title": "Low-Latency Audio Normalization Pipeline",
            "summary": "Overview of breaking the 150ms latency barrier by normalizing incoming audio into 16kHz mono WAV.",
            "sentence_indices": [0, 1],
        },
        {
            "chapter_id": "ch-2",
            "start": 8.5,
            "end": 18.3,
            "title": "INT8 Model Caching and TextTiling Chapters",
            "summary": "In-memory INT8 Faster-Whisper caching paired with MiniLM TextTiling topic boundary detection and citation search.",
            "sentence_indices": [2, 3],
        },
        {
            "chapter_id": "ch-3",
            "start": 18.3,
            "end": 24.0,
            "title": "Turning Recordings into Searchable Knowledge",
            "summary": "Wrap-up explaining how chapters, citations, and viewing lenses make audio and video immediately actionable.",
            "sentence_indices": [4],
        },
    ]

    def _build_initial_assets() -> tuple[str, list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
        file_hash = _write_playable_demo_wav(wav_path, duration_s=24.0)
        chs = generate_chapter_thumbnails(
            job_id,
            seed_chapters,
            original_filename="Neural_Systems_Briefing_Ep48.wav",
            original_rel_path="original.wav",
        )
        chs, _ = extract_chapter_entities(chs, transcript)
        dens = compute_density_series(chs, transcript, duration=24.0)
        sent = analyze_sentiment_timeline(transcript, duration=24.0)
        return file_hash, chs, dens, sent

    file_hash, chapters, density_series, sentiment_timeline = await asyncio.to_thread(_build_initial_assets)

    doc: dict[str, Any] = {
        "job_id": job_id,
        "filename": "Neural_Systems_Briefing_Ep48.wav",
        "title": "Neural Systems Ep. 48: Low-Latency Voice AI & Semantic Chapters",
        "subtitle": "Multi-speaker technical briefing on edge ASR, INT8 caching, and semantic chaptering",
        "category": "Artificial Intelligence",
        "summary": (
            "Elena Vance and Marcus Chen break down how 16kHz mono normalization, INT8 Faster-Whisper caching, "
            "and TextTiling embeddings turn long recordings into searchable knowledge."
        ),
        "cover_art": None,
        "model_version": "Faster-Whisper small (CPU int8)",
        "sample_rate": "16kHz Mono (ASR Normalized)",
        "speakers_count": 2,
        "speakers": ["Elena Vance", "Marcus Chen"],
        "highlight_clip": {
            "start_time": 8.6,
            "end_time": 18.2,
            "title": "INT8 Caching & TextTiling Topic Detection",
        },
        "duration": 24.0,
        "original_path": "original.wav",
        "file_hash": file_hash,
        "user_id": user_id,
        "upload_time": datetime.now(UTC),
        "status": "done",
        "failed_stage": None,
        "error": None,
        "transcript": transcript,
        "chapters": chapters,
        "filler_timestamps": [],
        "dead_air_timestamps": [],
        "highlight_clip_path": None,
        "speaker_map": {"Speaker 1": "Elena Vance", "Speaker 2": "Marcus Chen"},
        "language": "en",
        "language_probability": 0.99,
        "playback_position": 6.5,
        "options": {
            "whisper_model": "small",
            "enable_diarization": True,
            "enable_speaker_turns": True,
            "enable_chaptering": True,
            "enable_fillers": True,
            "task": "transcribe",
            "output_lens": "overview",
            "generate_lens_now": True,
        },
        "tags": ["Artificial Intelligence", "Podcasts", "Engineering", "Systems"],
        "action_items": [
            {
                "id": "act-demo-1",
                "task": "Benchmark INT8 memory footprints for Faster-Whisper models",
                "owner": "Elena Vance",
                "completed": False,
                "done": False,
            },
            {
                "id": "act-demo-2",
                "task": "Verify per-chapter grounded citation search ranking across recordings",
                "owner": "Marcus Chen",
                "completed": True,
                "done": True,
            },
        ],
        "share_token": f"demo-{secrets.token_hex(6)}",
        "study_guide": {},
        "lens": "overview",
        "suggested_lens": "podcast",
        "lens_outputs": {},
        "vocabulary_used": ["Faster-Whisper", "TextTiling", "INT8", "MiniLM"],
        "summary_variants": {},
        "density_series": density_series,
        "diarization_mode": "speaker_turns",
        "diarization_notice": None,
        "sentiment_timeline": sentiment_timeline,
    }

    def _finalize_lenses() -> None:
        doc["lens_outputs"]["overview"] = build_overview_lens(doc)
        study_envelope = generate_lens_output(doc, "study")
        doc["lens_outputs"]["study"] = study_envelope
        doc["study_guide"] = study_envelope.get("items") or {}

    await asyncio.to_thread(_finalize_lenses)
    await db["jobs"].replace_one({"job_id": job_id}, doc, upsert=True)

    # Warm & persist sentence/chapter embeddings off the login request path so cold `/auth/demo` stays fast.
    embed_fn = compute_embeddings
    tr_copy = [dict(s) for s in transcript]
    ch_copy = [dict(c) for c in chapters]

    def _backfill_embeddings() -> None:
        try:
            emb_tr, emb_ch = embed_fn(tr_copy, ch_copy)
            from pymongo import MongoClient

            sync_client = MongoClient(settings.MONGO_URI, serverSelectionTimeoutMS=2500, connectTimeoutMS=2500)
            try:
                sync_db = sync_client[settings.MONGO_DB_NAME]
                sync_db["jobs"].update_one(
                    {"job_id": job_id},
                    {"$set": {"transcript": emb_tr, "chapters": emb_ch}},
                )
            finally:
                sync_client.close()
        except Exception as emb_exc:  # noqa: BLE001
            print(f"[demo_seed] Async embedding backfill skipped for {job_id}: {emb_exc}")

    threading.Thread(target=_backfill_embeddings, daemon=True).start()
    return doc
