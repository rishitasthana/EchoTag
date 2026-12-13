"""
EchoTag — Live Audio WebSocket Streaming & Rolling VAD + Whisper Engine (Phase 10).

Handles 16kHz 16-bit mono PCM chunks streamed over WebSocket:
  - Per-user concurrency limits (`LIVE_MAX_CONCURRENT_SESSIONS`)
  - Max duration cap (`LIVE_MAX_DURATION_S`)
  - RMS energy Voice Activity Detection (VAD)
  - Cached lightweight Whisper (`tiny` or `base`) partial & final transcription
  - WAV persistence so stopping a stream queues a full normal EchoTag job
"""
from __future__ import annotations

import threading
import wave
from pathlib import Path

import numpy as np
from app.core.config import settings

_session_lock = threading.Lock()
_active_sessions: dict[str, int] = {}

_live_model = None
_live_model_size: str | None = None
_live_model_lock = threading.Lock()


def acquire_live_session(user_id: str) -> tuple[bool, int]:
    """
    Reserve a live capture slot for `user_id` within `LIVE_MAX_CONCURRENT_SESSIONS`.
    Returns `(allowed, active_count_after)`.
    """
    limit = max(1, int(settings.LIVE_MAX_CONCURRENT_SESSIONS))
    with _session_lock:
        cur = _active_sessions.get(user_id, 0)
        if cur >= limit:
            return False, cur
        _active_sessions[user_id] = cur + 1
        return True, cur + 1


def release_live_session(user_id: str) -> None:
    """Release one active live capture slot for `user_id`."""
    with _session_lock:
        cur = _active_sessions.get(user_id, 0)
        if cur <= 1:
            _active_sessions.pop(user_id, None)
        else:
            _active_sessions[user_id] = cur - 1


def get_live_session_count(user_id: str) -> int:
    with _session_lock:
        return _active_sessions.get(user_id, 0)


def compute_pcm_rms(pcm_bytes: bytes) -> float:
    """Compute normalized [0.0..1.0] RMS energy for Int16 mono PCM bytes."""
    if not pcm_bytes or len(pcm_bytes) < 2:
        return 0.0
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    samples = np.frombuffer(pcm_bytes[:usable], dtype=np.int16).astype(np.float32) / 32768.0
    if samples.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(samples * samples)))


def is_speech_chunk(pcm_bytes: bytes, threshold: float = 0.008) -> bool:
    """Simple energy-based VAD check on an incoming PCM chunk."""
    return compute_pcm_rms(pcm_bytes) >= threshold


def _get_live_whisper_model():
    global _live_model, _live_model_size
    size = settings.LIVE_WHISPER_MODEL_SIZE
    if size not in ("tiny", "base"):
        size = "tiny"
    with _live_model_lock:
        if _live_model is None or _live_model_size != size:
            from faster_whisper import WhisperModel

            _live_model = WhisperModel(
                size,
                device=settings.WHISPER_DEVICE,
                compute_type=settings.WHISPER_COMPUTE_TYPE,
            )
            _live_model_size = size
        return _live_model


def transcribe_pcm_window(pcm_bytes: bytes, sample_rate: int = 16000) -> str:
    """
    Transcribe an Int16 mono PCM buffer synchronously using the lightweight `tiny`/`base`
    Whisper model. Returns plain concatenated text (empty string for silent/too-short audio).
    """
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    if usable < sample_rate:  # < 0.5s audio
        return ""
    if compute_pcm_rms(pcm_bytes[:usable]) < 0.004:
        return ""

    audio_f32 = np.frombuffer(pcm_bytes[:usable], dtype=np.int16).astype(np.float32) / 32768.0
    model = _get_live_whisper_model()
    segments, _info = model.transcribe(
        audio_f32,
        beam_size=1,
        best_of=1,
        vad_filter=True,
    )
    parts = [seg.text.strip() for seg in segments if getattr(seg, "text", "").strip()]
    return " ".join(parts).strip()


def write_pcm_to_wav(pcm_bytes: bytes, dest_path: Path, sample_rate: int = 16000) -> Path:
    """Persist Int16 mono PCM bytes to a standard RIFF WAV container."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    usable = len(pcm_bytes) - (len(pcm_bytes) % 2)
    with wave.open(str(dest_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm_bytes[:usable])
    return dest_path
