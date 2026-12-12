"""
EchoTag — Recording density heatmap series (`density_series`).

Computes semantic density + topic-shift strength per 30-second window and per chapter
so the frontend scrubber can render a gradient strip and jump to peak moments.
"""
from __future__ import annotations

import math
from typing import Any

from app.core.config import settings

from pipeline.lens_common import (
    STOPWORDS,
    ensure_chapter_ids,
    fmt_time,
    get_recording_duration,
)


def _salient_word_count(text: str) -> int:
    words = [w.strip(".,!?;:\"'()[]{}").lower() for w in (text or "").split()]
    return sum(1 for w in words if len(w) >= 4 and w not in STOPWORDS)


def _total_word_count(text: str) -> int:
    return len((text or "").split())


def compute_density_series(
    chapters: list[dict[str, Any]],
    transcript: list[dict[str, Any]],
    duration: float | None = None,
    window_s: float | None = None,
) -> dict[str, Any]:
    """
    Build `density_series` containing:
      - `window_seconds`: float
      - `windows`: list of `{start, end, time_formatted, semantic_density, topic_shift, score, chapter_id, chapter_title}`
      - `chapters`: list of `{chapter_id, title, start, end, score, semantic_density}`
      - `peak`: highest-scoring window `{start, end, time_formatted, score, chapter_id, chapter_title}`
    """
    win = float(window_s or settings.DENSITY_WINDOW_S or 30.0)
    win = max(5.0, win)
    norm_chapters = ensure_chapter_ids(chapters or [])

    total_dur = float(duration or 0.0)
    if total_dur <= 0.0:
        total_dur = get_recording_duration({"chapters": norm_chapters, "transcript": transcript})
    if total_dur <= 0.0:
        total_dur = 30.0

    # Gather chapter boundary timestamps (excluding t=0) for topic-shift boosts
    boundary_times = [
        float(ch["start"])
        for ch in norm_chapters[1:]
        if float(ch.get("start") or 0.0) > 0.0
    ]

    num_windows = max(1, math.ceil(total_dur / win))
    raw_windows: list[dict[str, Any]] = []
    max_raw = 0.01

    for idx in range(num_windows):
        w_start = round(idx * win, 2)
        w_end = round(min(total_dur, (idx + 1) * win), 2)
        w_dur = max(1.0, w_end - w_start)

        total_words = 0
        salient_words = 0
        for seg in transcript or []:
            s_start = float(seg.get("start") or 0.0)
            s_end = float(seg.get("end") or s_start)
            mid = (s_start + s_end) / 2.0
            if w_start <= mid < w_end or (idx == num_windows - 1 and w_start <= mid <= w_end):
                txt = seg.get("text") or ""
                total_words += _total_word_count(txt)
                salient_words += _salient_word_count(txt)

        # Chapter overlapping midpoint
        w_mid = (w_start + w_end) / 2.0
        matched_ch = next(
            (c for c in norm_chapters if float(c["start"]) <= w_mid <= float(c["end"])),
            norm_chapters[0] if norm_chapters else None,
        )

        # Topic shift proximity strength (0..1) if a chapter boundary sits near/in this window
        shift_strength = 0.0
        for b_t in boundary_times:
            if w_start <= b_t <= w_end:
                shift_strength = 1.0
                break
            dist = min(abs(w_start - b_t), abs(w_end - b_t))
            if dist <= win * 0.5:
                shift_strength = max(shift_strength, round(1.0 - dist / (win * 0.5), 2))

        semantic_density = (salient_words * 1.4 + total_words * 0.6) / w_dur
        combined = semantic_density * (1.0 + 0.35 * shift_strength)
        max_raw = max(max_raw, combined)

        raw_windows.append({
            "index": idx,
            "start": w_start,
            "end": w_end,
            "time_formatted": fmt_time(w_start),
            "semantic_density": round(semantic_density, 3),
            "topic_shift": round(shift_strength, 3),
            "_raw": combined,
            "chapter_id": matched_ch.get("chapter_id") if matched_ch else None,
            "chapter_title": matched_ch.get("title") if matched_ch else None,
        })

    windows: list[dict[str, Any]] = []
    for item in raw_windows:
        raw_val = item.pop("_raw")
        norm_score = round(min(100.0, max(5.0 if transcript else 0.0, (raw_val / max_raw) * 100.0)))
        item["score"] = norm_score
        windows.append(item)

    # Per-chapter scores
    chapter_densities: list[dict[str, Any]] = []
    max_ch_raw = 0.01
    temp_chs: list[tuple[dict[str, Any], float]] = []
    for ch in norm_chapters:
        c_start = float(ch["start"])
        c_end = float(ch["end"])
        c_dur = max(1.0, c_end - c_start)
        sal = 0
        tot = 0
        for seg in transcript or []:
            mid = (float(seg.get("start") or 0.0) + float(seg.get("end") or seg.get("start") or 0.0)) / 2.0
            if c_start <= mid <= c_end:
                txt = seg.get("text") or ""
                tot += _total_word_count(txt)
                sal += _salient_word_count(txt)
        c_density = (sal * 1.4 + tot * 0.6) / c_dur
        max_ch_raw = max(max_ch_raw, c_density)
        temp_chs.append((ch, c_density))

    for ch, c_density in temp_chs:
        score = round(min(100.0, max(5.0 if transcript else 0.0, (c_density / max_ch_raw) * 100.0)))
        chapter_densities.append({
            "chapter_id": ch["chapter_id"],
            "title": ch.get("title") or "Chapter",
            "start": float(ch["start"]),
            "end": float(ch["end"]),
            "time_formatted": fmt_time(float(ch["start"])),
            "semantic_density": round(c_density, 3),
            "score": score,
        })

    peak = max(windows, key=lambda w: w["score"]) if windows else None

    return {
        "window_seconds": win,
        "duration": round(total_dur, 2),
        "windows": windows,
        "chapters": chapter_densities,
        "peak": peak,
    }
