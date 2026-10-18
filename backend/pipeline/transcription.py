"""
EchoTag — Stage 1: Transcription with faster-whisper.

Returns two structures:
  segments  — list of {start, end, text}  (Whisper VAD segments; stored in MongoDB)
  words     — list of {start, end, word}  (word-level timestamps; passed IN-MEMORY
               to filler_detection.py; NOT persisted to MongoDB)

Model is loaded as a module-level singleton: it is initialised once per Celery
worker process and reused across tasks, avoiding the expensive model reload cost.
"""
from __future__ import annotations

from typing import Any

from app.core.config import settings
from faster_whisper import WhisperModel

# ── PyAV Compatibility Patch ──────────────────────────────────────────────────
# PyAV 14+ removed metadata_errors parameter from av.open(), but faster-whisper
# still passes metadata_errors="ignore". Patch av.open to strip it if present.
try:
    import av
    _orig_av_open = av.open
    def _patched_av_open(*args, **kwargs):
        kwargs.pop("metadata_errors", None)
        return _orig_av_open(*args, **kwargs)
    av.open = _patched_av_open
except Exception:  # noqa: BLE001, S110
    pass

class TranscriptionResult(tuple):
    """
    Subclass of tuple (segments, words) providing backward-compatible 2-element
    unpacking while also exposing detected language metadata.
    """
    segments: list[dict]
    words: list[dict]
    language: str
    language_probability: float

    def __new__(
        cls,
        segments: list[dict],
        words: list[dict],
        language: str = "en",
        language_probability: float = 1.0,
    ):
        obj = super().__new__(cls, (segments, words))
        obj.segments = segments
        obj.words = words
        obj.language = language
        obj.language_probability = language_probability
        return obj


# ── Module-level cache per model size ─────────────────────────────────────────
_models: dict[str, WhisperModel] = {}


def get_whisper_model(model_size: str | None = None) -> WhisperModel:
    size = (model_size or settings.WHISPER_MODEL_SIZE).strip().lower()
    if size not in _models:
        print(f"[transcription] Loading Whisper '{size}' model "
              f"(device={settings.WHISPER_DEVICE}, compute={settings.WHISPER_COMPUTE_TYPE}) …")
        _models[size] = WhisperModel(
            size,
            device=settings.WHISPER_DEVICE,
            compute_type=settings.WHISPER_COMPUTE_TYPE,
        )
        print(f"[transcription] Whisper '{size}' model loaded.")
    return _models[size]


def transcribe(
    audio_path: str | Any,
    model_size: str | None = None,
    task: str = "transcribe",
) -> tuple[list[dict], list[dict]]:
    """
    Transcribe audio and return (segments, words).

    Args:
        audio_path: Path to the normalised 16 kHz mono WAV file.
        model_size: Optional whisper model size ('tiny', 'base', 'small', 'medium').
        task: 'transcribe' or 'translate' (Phase 3).

    Returns:
        segments: List of {start: float, end: float, text: str}
                  One entry per Whisper VAD segment (roughly sentence-sized).
                  These are persisted to MongoDB.

        words:    List of {start: float, end: float, word: str}
                  Word-level timestamps for precise filler detection.
                  *** Passed in-memory only — NOT stored in MongoDB ***
    """
    model = get_whisper_model(model_size)

    raw_segments, info = model.transcribe(
        str(audio_path),
        word_timestamps=True,    # required for filler detection
        vad_filter=True,         # skip non-speech regions
        vad_parameters={"min_silence_duration_ms": 500},
        language=None,           # auto-detect language
        task=task,
    )

    segments: list[dict] = []
    words: list[dict] = []

    for seg in raw_segments:
        text = seg.text.strip()
        if not text:
            continue

        segments.append({
            "start": round(seg.start, 3),
            "end": round(seg.end, 3),
            "text": text,
        })

        # Collect word-level timestamps (in-memory only)
        if seg.words:
            for w in seg.words:
                word_text = w.word.strip()
                if word_text:
                    words.append({
                        "start": round(w.start, 3),
                        "end": round(w.end, 3),
                        "word": word_text,
                    })

    detected_language = getattr(info, "language", "en") or "en"
    detected_prob = round(float(getattr(info, "language_probability", 1.0) or 1.0), 3)

    print(
        f"[transcription] Done. {len(segments)} segments, {len(words)} words detected. "
        f"Language: '{detected_language}' (confidence: {detected_prob * 100:.1f}%)"
    )
    return TranscriptionResult(segments, words, language=detected_language, language_probability=detected_prob)
