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
                    detail=f"File exceeds maximum allowed size limit of {settings.MAX_UPLOAD_SIZE_MB}MB (uploaded > {total_read // (1024 * 1024)}MB).",
                )
            hasher.update(chunk)
            out_file.write(chunk)
    return dest, hasher.hexdigest()


async def save_remote_url(
    url: str,
    job_id: str,
    max_bytes: int | None = None,
) -> tuple[Path, str, str]:
    """
    Download audio from a remote URL (YouTube, SoundCloud, podcast feed, or direct audio link).
    Returns (saved_path, sha256_hash, derived_title).
    """
    import asyncio
    import hashlib
    from urllib.parse import urlparse

    import httpx
    from fastapi import HTTPException, status

    url = url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid URL scheme. Must begin with http:// or https://",
        )

    out_dir = _job_dir(job_id)
    dest = out_dir / "original.mp3"
    derived_title = "Imported Audio Stream"

    # 1. Attempt yt-dlp first for video/audio hosts
    is_video_host = any(domain in url.lower() for domain in ("youtube.com", "youtu.be", "vimeo.com", "soundcloud.com", "twitch.tv"))
    downloaded = False

    if is_video_host:
        try:
            import yt_dlp

            def _ytdl_download():
                ydl_opts = {
                    "format": "bestaudio/best",
                    "outtmpl": str(out_dir / "original.%(ext)s"),
                    "postprocessors": [{
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "mp3",
                        "preferredquality": "192",
                    }],
                    "quiet": True,
                    "no_warnings": True,
                    "noplaylist": True,
                }
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(url, download=True)
                    return info.get("title") or "Imported Audio"

            title_res = await asyncio.to_thread(_ytdl_download)
            if dest.exists() and dest.stat().st_size > 0:
                derived_title = title_res
                downloaded = True
        except Exception as yt_err:  # noqa: BLE001
            print(f"[storage] yt-dlp attempt failed ({yt_err}), falling back to direct HTTP stream")

    # 2. Fallback or direct HTTP stream
    if not downloaded:
        parsed = urlparse(url)
        path_name = Path(parsed.path).name
        if path_name:
            clean_name = path_name.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")
            if clean_name:
                derived_title = clean_name.title()

        hasher = hashlib.sha256()
        total_read = 0
        try:
            async with (
                httpx.AsyncClient(follow_redirects=True, timeout=60.0) as client,
                client.stream("GET", url) as resp,
            ):
                if resp.status_code >= 400:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Failed to fetch audio from URL (HTTP {resp.status_code}).",
                    )
                with dest.open("wb") as out_f:
                    async for chunk in resp.aiter_bytes(chunk_size=1024 * 64):
                        total_read += len(chunk)
                        if max_bytes and total_read > max_bytes:
                            out_f.close()
                            dest.unlink(missing_ok=True)
                            raise HTTPException(
                                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                                detail="Audio file from URL exceeds the maximum allowed size limit.",
                            )
                        hasher.update(chunk)
                        out_f.write(chunk)
        except httpx.RequestError as exc:
            dest.unlink(missing_ok=True)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Network error downloading remote audio: {exc}",
            )

    if not dest.exists() or dest.stat().st_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not retrieve a valid audio stream from the provided URL.",
        )

    hasher = hashlib.sha256()
    with dest.open("rb") as f:
        while blk := f.read(1024 * 1024):
            hasher.update(blk)

    return dest, hasher.hexdigest(), derived_title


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
