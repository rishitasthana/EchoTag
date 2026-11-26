"""
EchoTag — File storage abstraction.

This module defines a clean interface that currently uses the local filesystem.
To swap to S3 (or any other provider) later, replace only the implementations
of `save_upload`, `get_audio_path`, and `delete_audio` — all callers stay the same.
"""
from pathlib import Path

from fastapi import UploadFile

from app.core.config import settings

# ── Internal helpers ──────────────────────────────────────────────────────────

def _job_dir(job_id: str) -> Path:
    """Return (and create) the per-job storage directory."""
    d = (settings.UPLOAD_DIR / job_id).resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


# ── Public interface ──────────────────────────────────────────────────────────

async def save_upload(file: UploadFile, job_id: str, max_bytes: int | None = None) -> tuple[Path, str]:
    """
    Persist an uploaded file to local storage in chunks and compute its SHA-256 hash.
    Returns (absolute_path, sha256_hash).
    """
    import hashlib

    suffix = Path(file.filename or "audio").suffix or ".audio"
    dest = _job_dir(job_id) / f"original{suffix}"

    hasher = hashlib.sha256()
    total_read = 0
    with dest.open("wb") as out_file:
        while chunk := await file.read(1024 * 1024):  # 1MB chunk
            total_read += len(chunk)
            if max_bytes and total_read > max_bytes:
                out_file.close()
                dest.unlink(missing_ok=True)
                from fastapi import HTTPException, status
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail="File exceeds the maximum upload size limit.",
                )
            hasher.update(chunk)
            out_file.write(chunk)
    return dest, hasher.hexdigest()


def get_audio_path(job_id: str, filename: str) -> Path:
    """
    Resolve the stored audio path for a given job.

    `filename` is the basename stored in the job document (e.g. 'original.mp3').
    """
    return _job_dir(job_id) / filename


def get_normalized_path(job_id: str) -> Path:
    """Return the expected path for the ffmpeg-normalised WAV."""
    return _job_dir(job_id) / "normalized.wav"


def delete_audio(job_id: str) -> None:
    """
    Remove all files for a job.
    Not called in the MVP pipeline — stub for a future TTL cleanup job.
    """
    import shutil
    job_dir = _job_dir(job_id)
    if job_dir.exists():
        shutil.rmtree(job_dir)
