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
                check=True,
            )
            return float(result.stdout.strip())
        except Exception:  # noqa: BLE001, S110
            pass

    # Fallback: parse Duration from ffmpeg -i output
    ffmpeg = _get_ffmpeg_exe()
    result = subprocess.run([ffmpeg, "-i", str(path)], capture_output=True, text=True, check=False)
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", result.stderr)
    if match:
        hours, mins, secs = match.groups()
        return float(hours) * 3600 + float(mins) * 60 + float(secs)

    return 0.0


def normalize(input_path: Path, job_id: str) -> Path:
    """
    Convert input audio to 16 kHz mono 16-bit PCM WAV.

    Args:
        input_path: Path to the original uploaded audio file.
        job_id:     Used to determine the output path.

    Returns:
        Path to the normalised WAV file.

    Raises:
        AudioTooLongError: If duration exceeds settings.MAX_DURATION_S.
        subprocess.CalledProcessError: If ffmpeg or ffprobe fails.
    """
    # ── Duration check ────────────────────────────────────────────────────────
    duration = _get_duration(input_path)
    if duration > settings.MAX_DURATION_S:
        raise AudioTooLongError(
            f"Audio duration ({duration:.0f}s) exceeds the "
            f"{settings.MAX_DURATION_S}s ({settings.MAX_DURATION_S // 3600}h) limit."
        )

    # ── Normalise ─────────────────────────────────────────────────────────────
    output_path = get_normalized_path(job_id)
    ffmpeg_exe = _get_ffmpeg_exe()

    subprocess.run(
        [
            ffmpeg_exe,
            "-y",                    # overwrite if exists
            "-i", str(input_path),
            "-ac", "1",              # mono
            "-ar", "16000",          # 16 kHz sample rate (Whisper's native rate)
            "-sample_fmt", "s16",    # 16-bit PCM
            "-vn",                   # strip video streams (e.g. mp4 with cover art)
            str(output_path),
        ],
        capture_output=True,
        check=True,
    )

    return output_path
