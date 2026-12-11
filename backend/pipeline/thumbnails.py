"""
EchoTag — Chapter Thumbnail Generator (Video keyframes + Audio waveform images).

For video recordings: extracts one keyframe per chapter via ffmpeg scene detection
inside `[start, end]`, falling back to the chapter midpoint timestamp.
For audio recordings: generates a compact PNG waveform thumbnail from audio PCM
samples (or deterministic acoustic envelope fallback when raw audio is absent).
"""
from __future__ import annotations

import hashlib
import math
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any

import numpy as np
from app.core.storage import get_audio_path, get_normalized_path, get_thumbnail_dir
from PIL import Image, ImageDraw


def is_video_filename(filename: str | None) -> bool:
    low = (filename or "").lower()
    return low.endswith((".mp4", ".mov", ".mkv", ".webm", ".avi"))


def _safe_chapter_id(chapter: dict[str, Any], idx: int) -> str:
    raw = str(chapter.get("chapter_id") or f"ch-{idx}")
    cleaned = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in raw)
    return cleaned or f"ch-{idx}"


def _extract_video_keyframe(video_path: Path, start: float, end: float, out_path: Path) -> bool:
    """Try ffmpeg scene detection within chapter bounds; fall back to chapter midpoint."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin or not video_path.exists():
        return False

    dur = max(0.2, float(end) - float(start))
    # 1. Scene detection pass inside [start, end]
    scene_cmd = [
        ffmpeg_bin,
        "-y",
        "-ss",
        f"{max(0.0, float(start)):.3f}",
        "-t",
        f"{dur:.3f}",
        "-i",
        str(video_path),
        "-vf",
        "select='gt(scene,0.25)',scale=480:-2",
        "-frames:v",
        "1",
        "-q:v",
        "4",
        str(out_path),
    ]
    try:
        subprocess.run(scene_cmd, check=False, capture_output=True, timeout=15)
        if out_path.exists() and out_path.stat().st_size > 200:
            return True
    except Exception as exc:  # noqa: BLE001
        print(f"[thumbnails] Scene keyframe extract fallback to midpoint: {exc}")

    # 2. Fallback: extract frame at chapter midpoint
    midpoint = max(0.0, float(start) + dur / 2.0)
    mid_cmd = [
        ffmpeg_bin,
        "-y",
        "-ss",
        f"{midpoint:.3f}",
        "-i",
        str(video_path),
        "-frames:v",
        "1",
        "-vf",
        "scale=480:-2",
        "-q:v",
        "4",
        str(out_path),
    ]
    try:
        subprocess.run(mid_cmd, check=False, capture_output=True, timeout=15)
        return out_path.exists() and out_path.stat().st_size > 200
    except Exception:  # noqa: BLE001
        return False


def _read_wav_slice_amplitudes(wav_path: Path, start: float, end: float, n_bars: int = 44) -> list[float] | None:
    """Compute normalized bar amplitudes for `[start, end]` from a PCM WAV file."""
    if not wav_path.exists():
        return None
    try:
        with wave.open(str(wav_path), "rb") as wf:
            rate = wf.getframerate()
            n_channels = wf.getnchannels()
            total_frames = wf.getnframes()
            if rate <= 0 or total_frames <= 0:
                return None
            start_frame = max(0, min(total_frames - 1, int(start * rate)))
            end_frame = max(start_frame + 1, min(total_frames, int(end * rate)))
            wf.setpos(start_frame)
            raw = wf.readframes(end_frame - start_frame)
            samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32)
            if n_channels > 1:
                samples = samples.reshape(-1, n_channels).mean(axis=1)
            if samples.size == 0:
                return None
            chunk = max(1, samples.size // n_bars)
            bars: list[float] = []
            for i in range(n_bars):
                seg = samples[i * chunk : (i + 1) * chunk]
                amp = float(np.sqrt(np.mean(seg * seg))) if seg.size else 0.0
                bars.append(amp)
            peak = max(bars) or 1.0
            return [min(1.0, max(0.12, b / peak)) for b in bars]
    except Exception:  # noqa: BLE001
        return None


def _render_waveform_png(
    out_path: Path,
    seed_key: str,
    amplitudes: list[float] | None = None,
    width: int = 320,
    height: int = 120,
) -> bool:
    """Render a compact dark studio waveform PNG thumbnail using Pillow."""
    n_bars = 44
    if not amplitudes:
        digest = hashlib.sha256(seed_key.encode("utf-8")).digest()
        amplitudes = []
        for i in range(n_bars):
            val = digest[i % len(digest)] / 255.0
            shaped = 0.2 + 0.75 * abs(math.sin(i * 0.45 + val * 3.1))
            amplitudes.append(round(min(1.0, max(0.14, shaped)), 3))

    img = Image.new("RGB", (width, height), (18, 20, 32))
    draw = ImageDraw.Draw(img)

    # Subtle top/bottom divider glow lines
    draw.line([(0, 1), (width, 1)], fill=(65, 52, 102), width=1)
    draw.line([(0, height - 2), (width, height - 2)], fill=(34, 88, 64), width=1)

    pad_x = 14
    usable_w = width - 2 * pad_x
    step = usable_w / max(1, len(amplitudes))
    bar_w = max(2, int(step * 0.62))
    mid_y = height // 2
    max_half_h = (height // 2) - 14

    for idx, amp in enumerate(amplitudes):
        bar_h = max(4, int(amp * max_half_h))
        x0 = int(pad_x + idx * step)
        x1 = x0 + bar_w
        ratio = idx / max(1, len(amplitudes) - 1)
        # Smooth violet -> mint accent gradient
        r = int(171 * (1 - ratio) + 83 * ratio)
        g = int(115 * (1 - ratio) + 224 * ratio)
        b = int(255 * (1 - ratio) + 118 * ratio)
        draw.rounded_rectangle(
            [x0, mid_y - bar_h, x1, mid_y + bar_h],
            radius=2,
            fill=(r, g, b),
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(out_path), format="PNG", optimize=True)
    return out_path.exists() and out_path.stat().st_size > 100


def generate_chapter_thumbnails(
    job_id: str,
    chapters: list[dict[str, Any]],
    original_filename: str | None = None,
    original_rel_path: str | None = None,
) -> list[dict[str, Any]]:
    """
    Generate per-chapter thumbnail images in the job's media thumbnails directory.
    Updates and returns copies of chapters with `thumbnail_path` and `thumbnail_url` set.
    """
    thumb_dir = get_thumbnail_dir(job_id)
    is_video = is_video_filename(original_filename or original_rel_path)

    wav_candidate = get_normalized_path(job_id)
    orig_candidate = get_audio_path(job_id, original_rel_path) if original_rel_path else None
    if not wav_candidate.exists() and orig_candidate and orig_candidate.exists() and orig_candidate.suffix.lower() == ".wav":
        wav_candidate = orig_candidate

    updated: list[dict[str, Any]] = []
    for idx, ch in enumerate(chapters):
        item = dict(ch)
        cid = _safe_chapter_id(item, idx)
        if not item.get("chapter_id"):
            item["chapter_id"] = cid
        start = float(item.get("start") if item.get("start") is not None else (item.get("start_time") or 0.0))
        end = float(item.get("end") if item.get("end") is not None else (item.get("end_time") or (start + 10.0)))

        rel_path = None
        if is_video and orig_candidate and orig_candidate.exists():
            jpg_name = f"{cid}.jpg"
            jpg_path = thumb_dir / jpg_name
            if _extract_video_keyframe(orig_candidate, start, end, jpg_path):
                rel_path = f"thumbnails/{jpg_name}"

        if not rel_path:
            png_name = f"{cid}.png"
            png_path = thumb_dir / png_name
            amps = _read_wav_slice_amplitudes(wav_candidate, start, end) if wav_candidate.exists() else None
            seed_key = f"{job_id}:{cid}:{start:.2f}-{end:.2f}:{item.get('title', '')}"
            if _render_waveform_png(png_path, seed_key, amplitudes=amps):
                rel_path = f"thumbnails/{png_name}"

        if rel_path:
            item["thumbnail_path"] = rel_path
            item["thumbnail_url"] = f"/api/v1/jobs/{job_id}/chapters/{cid}/thumbnail"
        updated.append(item)

    return updated
