"""
EchoTag — Stage 5b: Highlight clip generation.

Extracts the most content-dense chapter into a standalone audio clip
using ffmpeg. "Content density" is measured by word-count-per-second —
chapters with more speech packed per second are assumed to be the most
substantive and interesting.

The clip is saved alongside the normalised WAV and its path is persisted
to MongoDB so the frontend can offer a download link.
"""
from __future__ import annotations

import subprocess

from app.core.config import settings
from app.core.storage import get_normalized_path


def _content_density(chapter: dict, transcript: list[dict]) -> float:
    """
    Compute words-per-second for a chapter using the transcript sentences
    it spans.
    """
    duration = chapter["end"] - chapter["start"]
    if duration <= 0:
        return 0.0

    indices = chapter.get("sentence_indices", [])
    word_count = sum(
        len(transcript[i]["text"].split())
        for i in indices
        if i < len(transcript)
    )
    return word_count / duration


def generate_highlight_clip(
    job_id: str,
    chapters: list[dict],
    transcript: list[dict],
    max_duration: float | None = None,
) -> str | None:
    """
    Extract the most content-dense chapter as an MP3 highlight clip.

    Args:
        job_id:       Job identifier for resolving audio paths.
        chapters:     List of chapter dicts with start/end/sentence_indices.
        transcript:   Full sentence-level transcript.
        max_duration: Maximum clip duration in seconds (default from config).

    Returns:
        Relative filename of the highlight clip (e.g. 'highlight.mp3'),
        or None if no chapters are available.
    """
    if not chapters:
        return None

    max_dur = max_duration or settings.HIGHLIGHT_DURATION_S

    # Rank chapters by content density (words-per-second)
    ranked = sorted(
        chapters,
        key=lambda ch: _content_density(ch, transcript),
        reverse=True,
    )

    best = ranked[0]
    clip_start = best["start"]
    clip_duration = min(best["end"] - best["start"], max_dur)

    if clip_duration <= 0:
        return None

    source_path = get_normalized_path(job_id)
    if not source_path.exists():
        return None

    output_filename = "highlight.mp3"
    output_path = source_path.parent / output_filename

    from pipeline.audio_normalizer import _get_ffmpeg_exe
    ffmpeg_exe = _get_ffmpeg_exe()

    subprocess.run(
        [
            ffmpeg_exe,
            "-y",
            "-i", str(source_path),
            "-ss", str(round(clip_start, 3)),
            "-t", str(round(clip_duration, 3)),
            "-codec:a", "libmp3lame",
            "-q:a", "2",          # ~190 kbps VBR — good quality, small file
            "-ar", "44100",       # standard MP3 sample rate
            str(output_path),
        ],
        capture_output=True,
        check=True,
    )

    print(f"[highlight_clip] Generated {clip_duration:.1f}s highlight from "
          f"chapter '{best.get('title', 'Untitled')}' -> {output_filename}")
    return output_filename
