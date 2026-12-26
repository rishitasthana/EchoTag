"""
EchoTag — Speaker labels for a new recording.

By default speakers are recognised by voice (pipeline/voice_speakers.py), or guessed from pauses
("Speaker turns") when that model is not installed.

When the user asks for pyannote, `ENABLE_PYANNOTE=true`, `HF_TOKEN` is configured, and `pyannote.audio` is
installed, pyannote is used instead. If any of that is missing, the result is pause-based "Speaker turns"
with a clear UI status notice.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from app.core.config import settings


def tag_speakers(sentences: list[dict], silence_threshold_s: float = 1.2) -> list[dict]:
    """
    Assign speaker turn labels ("Speaker 1", "Speaker 2") to sentence objects
    using pause gaps between consecutive utterances.
    """
    if not sentences:
        return []

    current_speaker_idx = 1
    tagged_sentences = []

    for i, sent in enumerate(sentences):
        item = dict(sent)

        if i > 0:
            prev_end = sentences[i - 1]["end"]
            gap = sent["start"] - prev_end
            if gap >= silence_threshold_s:
                current_speaker_idx = 2 if current_speaker_idx == 1 else 1

        item["speaker"] = f"Speaker {current_speaker_idx}"
        tagged_sentences.append(item)

    return tagged_sentences


def _format_speaker_label(raw_label: str, label_map: dict[str, str]) -> str:
    if raw_label not in label_map:
        label_map[raw_label] = f"Speaker {len(label_map) + 1}"
    return label_map[raw_label]


def _by_voice_or_pauses(
    sentences: list[dict[str, Any]],
    audio_path: str | Path | None,
    silence_threshold_s: float,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Recognise speakers by voice when the model is installed, and guess them from pauses otherwise."""
    from pipeline import voice_speakers

    notice = None
    if audio_path and voice_speakers.is_available():
        try:
            tagged = voice_speakers.label_by_voice(sentences, audio_path)
            return tagged, {"mode": "voice", "label": "Recognised by voice", "notice": None}
        except Exception as exc:  # noqa: BLE001
            print(f"[speaker_tagger] Voice recognition failed: {type(exc).__name__}: {exc}")
            notice = "The voices could not be recognised, so speakers are guessed from pauses."
    return (
        tag_speakers(sentences, silence_threshold_s=silence_threshold_s),
        {"mode": "speaker_turns", "label": "Speaker turns", "notice": notice},
    )


def diarize_speakers(
    sentences: list[dict[str, Any]],
    audio_path: str | Path | None = None,
    use_pyannote: bool = False,
    silence_threshold_s: float = 1.2,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """
    Label `sentences` by voice, or with pyannote.audio when requested + enabled + authenticated + available.
    Falls back cleanly to pause-based Speaker turns with metadata.
    """
    if not sentences:
        return [], {"mode": "speaker_turns", "label": "Speaker turns", "notice": None}

    if not use_pyannote:
        return _by_voice_or_pauses(sentences, audio_path, silence_threshold_s)

    if not settings.ENABLE_PYANNOTE:
        return (
            tag_speakers(sentences, silence_threshold_s=silence_threshold_s),
            {
                "mode": "speaker_turns",
                "label": "Speaker turns",
                "notice": "Neural diarization is disabled (ENABLE_PYANNOTE=false); using Speaker turns.",
            },
        )

    if not (settings.HF_TOKEN or "").strip():
        return (
            tag_speakers(sentences, silence_threshold_s=silence_threshold_s),
            {
                "mode": "speaker_turns",
                "label": "Speaker turns",
                "notice": "Neural diarization requires HF_TOKEN in backend config; fell back to Speaker turns.",
            },
        )

    if not audio_path or not Path(audio_path).exists():
        return (
            tag_speakers(sentences, silence_threshold_s=silence_threshold_s),
            {
                "mode": "speaker_turns",
                "label": "Speaker turns",
                "notice": "Audio file unavailable for pyannote diarization; fell back to Speaker turns.",
            },
        )

    try:
        from pyannote.audio import Pipeline  # type: ignore

        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            use_auth_token=settings.HF_TOKEN.strip(),
        )
        annotation = pipeline(str(audio_path))
        turns: list[tuple[float, float, str]] = []
        for turn, _track, speaker_raw in annotation.itertracks(yield_label=True):
            turns.append((float(turn.start), float(turn.end), str(speaker_raw)))

        if not turns:
            raise RuntimeError("No speaker turns returned by pyannote pipeline.")

        label_map: dict[str, str] = {}
        tagged: list[dict[str, Any]] = []
        for sent in sentences:
            item = dict(sent)
            s_start = float(item.get("start") or 0.0)
            s_end = float(item.get("end") or s_start)
            best_raw = turns[0][2]
            best_overlap = -1.0
            for t_start, t_end, spk_raw in turns:
                overlap = min(s_end, t_end) - max(s_start, t_start)
                if overlap > best_overlap:
                    best_overlap = overlap
                    best_raw = spk_raw
            item["speaker"] = _format_speaker_label(best_raw, label_map)
            tagged.append(item)

        return tagged, {
            "mode": "neural_diarization",
            "label": "Neural diarization (pyannote)",
            "notice": None,
        }
    except Exception as exc:  # noqa: BLE001
        print(f"[speaker_tagger] pyannote fallback to Speaker turns: {exc}")
        return (
            tag_speakers(sentences, silence_threshold_s=silence_threshold_s),
            {
                "mode": "speaker_turns",
                "label": "Speaker turns",
                "notice": f"Neural diarization unavailable ({type(exc).__name__}); fell back to Speaker turns.",
            },
        )
