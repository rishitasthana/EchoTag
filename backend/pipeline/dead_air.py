"""
EchoTag — Stage 4b: Dead air / silence detection.

Uses librosa to find silence stretches exceeding the configured minimum
duration and returns their start/end timestamps.

Threshold and minimum duration are configurable via config.py — no magic numbers.
"""
from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np
import soundfile as sf
from app.core.config import settings

_FRAME = 2048
_HOP = 512
_BLOCK_FRAMES = 20_000  # About 10 minutes at 16 kHz, so memory use doesn't grow with the recording


def _split_non_silent(audio_path: str | Path) -> tuple[np.ndarray, int, int]:
    """
    Same result as `librosa.effects.split`, read block by block instead of loading the whole file.
    Returns (non-silent [start, end] sample intervals, total samples, sample rate).
    """
    pad = _FRAME // 2
    levels: list[np.ndarray] = []
    with sf.SoundFile(str(audio_path)) as f:
        sr, total = f.samplerate, f.frames
        n_frames = 1 + total // _HOP if total else 0
        for first in range(0, n_frames, _BLOCK_FRAMES):
            count = min(_BLOCK_FRAMES, n_frames - first)
            # Frame i is centred on sample i * hop, with zeros beyond both ends of the file.
            lo = first * _HOP - pad
            hi = lo + (count - 1) * _HOP + _FRAME
            f.seek(max(0, lo))
            y = f.read(min(total, hi) - max(0, lo), dtype="float32", always_2d=True).mean(axis=1)
            y = np.pad(y, (max(0, -lo), max(0, hi - total)))
            levels.append(librosa.feature.rms(y=y, frame_length=_FRAME, hop_length=_HOP, center=False)[0])
    if not levels:
        return np.empty((0, 2), dtype=int), total, sr

    rms = np.concatenate(levels)
    loud = librosa.amplitude_to_db(rms, ref=np.max, top_db=None) > -settings.SILENCE_THRESHOLD_DB
    edges = np.flatnonzero(np.diff(np.concatenate(([False], loud, [False])).astype(int)))
    intervals = np.minimum(edges.reshape(-1, 2) * _HOP, total)
    return intervals, total, sr


def detect_dead_air(audio_path: str | Path) -> list[dict]:
    """
    Identify silence stretches longer than settings.MIN_SILENCE_DURATION_S.

    Args:
        audio_path: Path to the normalised 16 kHz mono WAV file.
                    Using the normalised file ensures consistent sample rate
                    for sample → seconds conversion.

    Returns:
        List of {start: float, end: float} dicts (seconds).
    """
    non_silent, total_samples, sr = _split_non_silent(audio_path)

    if len(non_silent) == 0:
        # Entire file is silence (edge case)
        duration = total_samples / sr
        return [{"start": 0.0, "end": round(duration, 3)}]

    # Invert non-silent intervals to find silence stretches
    silence_intervals: list[dict] = []

    # Gap before first non-silent region
    if non_silent[0][0] > 0:
        silence_intervals.append({
            "start": 0.0,
            "end": round(non_silent[0][0] / sr, 3),
        })

    # Gaps between non-silent regions
    for i in range(len(non_silent) - 1):
        gap_start = non_silent[i][1]
        gap_end = non_silent[i + 1][0]
        if gap_end > gap_start:
            silence_intervals.append({
                "start": round(gap_start / sr, 3),
                "end": round(gap_end / sr, 3),
            })

    # Gap after last non-silent region
    last_end = non_silent[-1][1]
    if last_end < total_samples:
        silence_intervals.append({
            "start": round(last_end / sr, 3),
            "end": round(total_samples / sr, 3),
        })

    # Filter to only silences longer than the threshold
    min_duration = settings.MIN_SILENCE_DURATION_S
    dead_air = [
        s for s in silence_intervals
        if (s["end"] - s["start"]) >= min_duration
    ]

    print(f"[dead_air] {len(dead_air)} dead air stretches detected "
          f"(>{min_duration}s threshold).")
    return dead_air
