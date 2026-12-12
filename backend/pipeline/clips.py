"""
EchoTag — On-demand audio/video clip extractor using ffmpeg.

Extracts bounded segments (max 10 minutes / settings.MAX_CLIP_DURATION_S) into
a temporary directory and cleans up all temp files before returning bytes.
"""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Literal

from app.core.config import settings

from pipeline.thumbnails import is_video_filename

ClipFormat = Literal["audio", "video"]


def extract_media_clip(
    source_path: Path,
    start: float,
    end: float,
    fmt: ClipFormat = "audio",
    source_filename: str | None = None,
) -> tuple[bytes, str, str]:
    """
    Cut `[start, end]` from `source_path` with ffmpeg using a temporary directory
    that is removed unconditionally when finished.

    Returns:
        (clip_bytes, media_type, file_extension)
    """
    if not source_path.exists():
        raise FileNotFoundError("Source media file not found on disk.")

    s = round(float(start), 3)
    e = round(float(end), 3)
    if s < 0 or e <= s:
        raise ValueError("Clip start must be >= 0 and end must be greater than start.")

    clip_dur = e - s
    if clip_dur > settings.MAX_CLIP_DURATION_S:
        raise ValueError(
            f"Requested clip duration ({clip_dur:.1f}s) exceeds maximum allowed {int(settings.MAX_CLIP_DURATION_S)}s (10 minutes)."
        )

    is_video_source = is_video_filename(source_filename or source_path.name)
    if fmt == "video" and not is_video_source:
        raise ValueError("Video clip export requires a video recording; choose audio format instead.")

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg binary is not installed or unavailable on PATH.")

    ext = "mp4" if fmt == "video" else "mp3"
    media_type = "video/mp4" if fmt == "video" else "audio/mpeg"

    with tempfile.TemporaryDirectory(prefix="echotag_clip_") as tmp_dir:
        out_path = Path(tmp_dir) / f"clip.{ext}"
        if fmt == "video":
            cmd = [
                ffmpeg_bin,
                "-y",
                "-ss",
                str(s),
                "-t",
                str(round(clip_dur, 3)),
                "-i",
                str(source_path),
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                str(out_path),
            ]
        else:
            cmd = [
                ffmpeg_bin,
                "-y",
                "-ss",
                str(s),
                "-t",
                str(round(clip_dur, 3)),
                "-i",
                str(source_path),
                "-vn",
                "-codec:a",
                "libmp3lame",
                "-q:a",
                "2",
                str(out_path),
            ]

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
        if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
            err_tail = (proc.stderr or "").strip()[-240:]
            raise RuntimeError(f"ffmpeg failed to extract clip: {err_tail}")

        return out_path.read_bytes(), media_type, ext
