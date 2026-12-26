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

import inspect
import wave
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import numpy as np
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
    unpacking while also exposing detected language metadata and vocabulary terms used.
    """
    segments: list[dict]
    words: list[dict]
    language: str
    language_probability: float
    vocabulary_used: list[str]

    def __new__(
        cls,
        segments: list[dict],
        words: list[dict],
        language: str = "en",
        language_probability: float = 1.0,
        vocabulary_used: list[str] | None = None,
    ):
        obj = super().__new__(cls, (segments, words))
        obj.segments = segments
        obj.words = words
        obj.language = language
        obj.language_probability = language_probability
        obj.vocabulary_used = list(vocabulary_used or [])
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


def build_whisper_prompt(custom_terms: list[str] | None, max_chars: int | None = None) -> tuple[str | None, list[str]]:
    """
    Format and truncate custom vocabulary terms cleanly to fit Whisper's prompt budget.
    Returns `(prompt_str_or_none, used_terms)`.
    """
    if not custom_terms:
        return None, []
    limit = max_chars if max_chars is not None else settings.WHISPER_PROMPT_MAX_CHARS
    prefix = "Vocabulary: "
    used: list[str] = []
    seen: set[str] = set()
    cur_len = len(prefix)

    for raw in custom_terms:
        term = str(raw or "").strip()
        if not term:
            continue
        low = term.lower()
        if low in seen:
            continue
        addition = f"{', ' if used else ''}{term}"
        if cur_len + len(addition) > limit:
            break
        used.append(term)
        seen.add(low)
        cur_len += len(addition)

    if not used:
        return None, []
    return f"{prefix}{', '.join(used)}", used


# Whisper prepares its whole input in memory at once, which takes several GB for a long recording,
# so anything longer than one part is transcribed part by part.
PART_S = 20 * 60
# Each part ends at the quietest moment in its last seconds, so that no word is cut in half.
CUT_SEARCH_S = 30


def _wav_duration(path: str) -> float:
    """Length of a PCM WAV in seconds, or 0 when the file isn't one."""
    try:
        with wave.open(path, "rb") as wf:
            return wf.getnframes() / wf.getframerate()
    except (OSError, EOFError, wave.Error, ZeroDivisionError):
        return 0.0


def _wav_parts(path: str) -> Iterator[tuple[float, np.ndarray]]:
    """Yield (start in seconds, float32 samples) for consecutive parts of a 16 kHz mono 16-bit WAV."""
    with wave.open(path, "rb") as wf:
        rate, total = wf.getframerate(), wf.getnframes()
        start = 0
        while start < total:
            wf.setpos(start)
            samples = np.frombuffer(wf.readframes(PART_S * rate), dtype=np.int16).astype(np.float32) / 32768.0
            if start + len(samples) < total:
                window = rate // 5  # 0.2 s
                tail_start = len(samples) - CUT_SEARCH_S * rate
                tail = samples[tail_start:]
                tail = tail[: len(tail) // window * window].reshape(-1, window)
                quietest = int(np.argmin((tail * tail).mean(axis=1)))
                samples = samples[: tail_start + quietest * window + window // 2]
            yield start / rate, samples
            start += len(samples)


def transcribe(
    audio_path: str | Any,
    model_size: str | None = None,
    task: str = "transcribe",
    custom_terms: list[str] | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> tuple[list[dict], list[dict]]:
    """
    Transcribe audio with optional custom vocabulary prompt biasing and return (segments, words).
    `on_progress` is called with the fraction of the recording done so far (0 to 1).
    """
    model = get_whisper_model(model_size)
    prompt_str, used_terms = build_whisper_prompt(custom_terms)

    transcribe_kwargs: dict[str, Any] = {
        "word_timestamps": True,
        "vad_filter": True,
        "vad_parameters": {"min_silence_duration_ms": 500},
        "language": None,
        "task": task,
    }
    if prompt_str:
        sig = inspect.signature(model.transcribe)
        if "initial_prompt" in sig.parameters or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        ):
            transcribe_kwargs["initial_prompt"] = prompt_str
        if "hotwords" in sig.parameters or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        ):
            transcribe_kwargs["hotwords"] = ", ".join(used_terms)

    duration = _wav_duration(str(audio_path)) if Path(str(audio_path)).suffix.lower() == ".wav" else 0.0
    parts: Any = _wav_parts(str(audio_path)) if duration > PART_S else [(0.0, str(audio_path))]

    segments: list[dict] = []
    words: list[dict] = []
    detected_language: str | None = None
    detected_prob = 1.0

    for offset, audio in parts:
        raw_segments, info = model.transcribe(audio, **transcribe_kwargs)

        spoken = False
        for seg in raw_segments:
            text = seg.text.strip()
            if not text:
                continue
            spoken = True

            segments.append({
                "start": round(offset + seg.start, 3),
                "end": round(offset + seg.end, 3),
                "text": text,
            })

            # Collect word-level timestamps (in-memory only)
            if seg.words:
                for w in seg.words:
                    word_text = w.word.strip()
                    if word_text:
                        words.append({
                            "start": round(offset + w.start, 3),
                            "end": round(offset + w.end, 3),
                            "word": word_text,
                        })
            if on_progress and duration:
                on_progress(min(1.0, (offset + seg.end) / duration))

        # The first part with speech decides the language, and later parts keep to it.
        if detected_language is None and (spoken or duration <= PART_S):
            detected_language = getattr(info, "language", "en") or "en"
            detected_prob = round(float(getattr(info, "language_probability", 1.0) or 1.0), 3)
            transcribe_kwargs["language"] = detected_language

    detected_language = detected_language or "en"

    print(
        f"[transcription] Done. {len(segments)} segments, {len(words)} words detected. "
        f"Language: '{detected_language}' (confidence: {detected_prob * 100:.1f}%)"
    )
    return TranscriptionResult(
        segments,
        words,
        language=detected_language,
        language_probability=detected_prob,
        vocabulary_used=used_terms,
    )
