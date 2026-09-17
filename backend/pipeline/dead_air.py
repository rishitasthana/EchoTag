"""
EchoTag — Stage 4b: Dead air / silence detection.

Uses librosa to find silence stretches exceeding the configured minimum
duration and returns their start/end timestamps.

Threshold and minimum duration are configurable via config.py — no magic numbers.
"""
from __future__ import annotations

from pathlib import Path
from typing import Dict, List

import librosa
import numpy as np

from app.core.config import settings


def detect_dead_air(audio_path: str | Path) -> List[Dict]:
    """
    Identify silence stretches longer than settings.MIN_SILENCE_DURATION_S.

    Args:
        audio_path: Path to the normalised 16 kHz mono WAV file.
                    Using the normalised file ensures consistent sample rate
                    for sample → seconds conversion.

    Returns:
        List of {start: float, end: float} dicts (seconds).
    """
    y, sr = librosa.load(str(audio_path), sr=None, mono=True)

    # Find non-silent intervals
    non_silent = librosa.effects.split(
        y,
        top_db=settings.SILENCE_THRESHOLD_DB,
        frame_length=2048,
        hop_length=512,
    )

    if len(non_silent) == 0:
        # Entire file is silence (edge case)
        duration = len(y) / sr
        return [{"start": 0.0, "end": round(duration, 3)}]

    # Invert non-silent intervals to find silence stretches
    silence_intervals: List[Dict] = []
    total_samples = len(y)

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
