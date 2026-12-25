"""
EchoTag — Stage 0.5: Audio normalisation.

Converts any uploaded audio format to a clean 16 kHz mono WAV using ffmpeg.
This ensures consistent behaviour across faster-whisper, librosa, and pydub
regardless of what format the user uploaded (mp3, m4a, ogg, flac, webm, …).

Also checks audio duration against the configured hard cap.
"""
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from app.core.config import settings
from app.core.storage import get_normalized_path


class AudioTooLongError(ValueError):
    """Raised when audio exceeds MAX_DURATION_S."""


def _get_ffmpeg_exe() -> str:
    """Return system ffmpeg executable path, falling back to imageio_ffmpeg if needed."""
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        return ffmpeg
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:  # noqa: BLE001
        return "ffmpeg"


def _get_duration(path: Path) -> float:
    """Return audio duration in seconds using ffprobe or ffmpeg info parsing."""
    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        try:
            result = subprocess.run(
                [
                    ffprobe,
                    "-v", "error",
                    "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    str(path),
                ],
                capture_output=True,
                text=True,
                timeout=30,
                check=True,
            )
            return float(result.stdout.strip())
        except Exception:  # noqa: BLE001, S110
            pass

    # Fallback: parse Duration from ffmpeg -i output
    ffmpeg = _get_ffmpeg_exe()
    result = subprocess.run(
        [ffmpeg, "-i", str(path)],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", result.stderr)
    if match:
        hours, mins, secs = match.groups()
        return float(hours) * 3600 + float(mins) * 60 + float(secs)

    return 0.0


def normalize(input_path: Path, job_id: str) -> Path:
    """
    Convert input audio to 16 kHz mono 16-bit PCM WAV inside a per-job temporary staging dir.
    Enforces duration cap, subprocess timeout, and thread limits.
    """
    duration = _get_duration(input_path)
    if duration > settings.MAX_DURATION_S:
        raise AudioTooLongError(
            f"Audio duration ({duration:.0f}s) exceeds the "
            f"{settings.MAX_DURATION_S}s ({settings.MAX_DURATION_S // 3600}h) limit."
        )

    output_path = get_normalized_path(job_id)
    ffmpeg_exe = _get_ffmpeg_exe()
    timeout_s = max(30, int(settings.FFMPEG_TIMEOUT_S))
    threads = max(1, int(settings.FFMPEG_THREADS))

    with tempfile.TemporaryDirectory(prefix=f"echotag_norm_{job_id[:16]}_") as tmp_dir:
        staged_out = Path(tmp_dir) / "normalized.wav"
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-threads", str(threads),
                "-i", str(input_path),
                "-ac", "1",
                "-ar", "16000",
                "-sample_fmt", "s16",
                "-vn",
                str(staged_out),
            ],
            capture_output=True,
            timeout=timeout_s,
            check=True,
        )
        shutil.move(str(staged_out), str(output_path))

    return output_path
