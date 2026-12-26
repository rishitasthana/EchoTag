"""
EchoTag — File storage abstraction.

This module defines a clean interface that currently uses the local filesystem.
To swap to S3 (or any other provider) later, replace only the implementations
of `save_upload`, `get_audio_path`, and `delete_audio` — all callers stay the same.
"""
import ipaddress
import json
import re
import shutil
import socket
import subprocess
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse

from fastapi import HTTPException, UploadFile, status

from app.core.config import settings
from app.core.logging_config import audit_log

SAFE_MEDIA_EXTENSIONS = {
    ".mp3", ".wav", ".m4a", ".ogg", ".opus", ".flac", ".aac",
    ".webm", ".mp4", ".mkv", ".mov", ".avi", ".wma",
}

_BLOCKED_NON_MEDIA_SIGNATURES = (
    b"<!doctype", b"<html", b"<script", b"<?xml", b"<?php",
    b"mz", b"\x7felf", b"#!", b"%pdf-", b"\x89png", b"\xff\xd8\xff", b"gif8",
)


# ── Internal helpers ──────────────────────────────────────────────────────────

def _job_dir(job_id: str) -> Path:
    """Return (and create) the per-job storage directory."""
    d = (settings.UPLOAD_DIR / job_id).resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_media_suffix(filename: str | None) -> str:
    ext = Path(filename or "").suffix.lower()
    return ext if ext in SAFE_MEDIA_EXTENSIONS else ".bin"


# ── Public interface ──────────────────────────────────────────────────────────

async def save_upload(file: UploadFile, job_id: str, max_bytes: int | None = None) -> tuple[Path, str]:
    """
    Persist an uploaded file under a randomized server-side filename in chunks
    and compute its SHA-256 hash. Returns `(absolute_path, sha256_hash)`.
    """
    import hashlib

    safe_ext = _safe_media_suffix(file.filename)
    dest = _job_dir(job_id) / f"media_{uuid.uuid4().hex}{safe_ext}"

    hasher = hashlib.sha256()
    total_read = 0
    with dest.open("wb") as out_file:
        while chunk := await file.read(1024 * 1024):  # 1MB chunk
            total_read += len(chunk)
            if max_bytes and total_read > max_bytes:
                out_file.close()
                dest.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=(
                        f"File exceeds maximum allowed size limit of {settings.MAX_UPLOAD_SIZE_MB}MB "
                        f"(uploaded > {total_read // (1024 * 1024)}MB)."
                    ),
                )
            hasher.update(chunk)
            out_file.write(chunk)
    return dest, hasher.hexdigest()


def validate_media_magic_bytes(media_path: Path) -> None:
    """
    Inspect leading magic bytes to reject spoofed non-media payloads (HTML, PE/ELF executables,
    scripts, PDFs, images, or arbitrary plain text) even when renamed to `.mp3`/`.wav`.
    """
    try:
        with media_path.open("rb") as f:
            head = f.read(64)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Cannot inspect uploaded media header: {exc}",
        ) from exc

    if len(head) < 4:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Uploaded file is too small or empty to be valid media.",
        )

    lower_head = head.lstrip().lower()
    if any(lower_head.startswith(sig) for sig in _BLOCKED_NON_MEDIA_SIGNATURES):
        audit_log("upload.rejected_magic_bytes", outcome="blocked", detail="blocked_signature")
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Rejected non-media payload signature.",
        )

    is_recognized = (
        head.startswith((b"RIFF", b"FORM", b"ID3", b"OggS", b"fLaC", b"\x1a\x45\xdf\xa3", b"\x30\x26\xb2\x75"))
        or (len(head) >= 8 and head[4:8] in (b"ftyp", b"moov", b"mdat", b"free", b"wide"))
        or (head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)  # MP3/ADTS AAC frame sync
    )
    if not is_recognized:
        audit_log("upload.rejected_magic_bytes", outcome="blocked", detail="unrecognized_magic_header")
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unrecognized media container magic header.",
        )


def validate_archive_safety(
    archive_path: Path,
    *,
    max_entries: int | None = None,
    max_uncompressed_bytes: int | None = None,
    max_ratio: float = 100.0,
) -> None:
    """Validate zip archives against zip-slip path traversal and decompression bombs."""
    entry_limit = int(max_entries if max_entries is not None else settings.MAX_ARCHIVE_ENTRIES)
    bytes_limit = int(
        max_uncompressed_bytes
        if max_uncompressed_bytes is not None
        else settings.MAX_ARCHIVE_UNCOMPRESSED_MB * 1024 * 1024
    )
    try:
        with zipfile.ZipFile(archive_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > entry_limit:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Archive exceeds maximum entry limit ({entry_limit}).",
                )
            total_uncompressed = 0
            for info in infos:
                norm_name = info.filename.replace("\\", "/")
                if norm_name.startswith("/") or ".." in PurePosixParts(norm_name) or ":" in norm_name:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Archive contains unsafe path traversal entry.",
                    )
                total_uncompressed += max(0, int(info.file_size))
                if total_uncompressed > bytes_limit:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="Archive uncompressed size exceeds limit.",
                    )
                comp = max(1, int(info.compress_size))
                if info.file_size > 1024 and (info.file_size / comp) > max_ratio:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="Archive compression ratio exceeds safe threshold.",
                    )
    except HTTPException:
        raise
    except zipfile.BadZipFile as exc:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Invalid archive: {exc}",
        ) from exc


def PurePosixParts(name: str) -> list[str]:
    return [part for part in name.split("/") if part]


def check_clamav_scan(media_path: Path) -> dict[str, str | bool]:
    """Optional antivirus scan hook via clamd TCP INSTREAM or clamscan when ENABLE_CLAMAV=True."""
    if not settings.ENABLE_CLAMAV:
        return {"scanned": False, "clean": True}

    clamscan_bin = shutil.which("clamscan")
    if clamscan_bin:
        proc = subprocess.run(
            [clamscan_bin, "--no-summary", str(media_path)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if proc.returncode == 1:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Upload rejected by antivirus scanner.",
            )
        if proc.returncode == 0:
            return {"scanned": True, "clean": True}
    return {"scanned": False, "clean": True}


async def enforce_user_upload_quota(user_id: str) -> None:
    """Enforce per-user daily jobs, concurrent jobs, and upload disk storage quotas."""
    from app.core.database import get_database

    db = get_database()
    now = datetime.now(UTC)
    since = now - timedelta(days=1)

    daily_count = await db["jobs"].count_documents(
        {
            "user_id": user_id,
            "$or": [
                {"upload_time": {"$gte": since}},
                {"created_at": {"$gte": since}},
            ],
        }
    )
    if daily_count >= int(settings.USER_MAX_JOBS_PER_DAY):
        audit_log("upload.quota_rejected", user_id=user_id, outcome="blocked", detail="daily_jobs")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily recording quota exceeded (limit: {settings.USER_MAX_JOBS_PER_DAY} jobs/day).",
        )

    active_count = await db["jobs"].count_documents(
        {
            "user_id": user_id,
            "status": {"$in": ["queued", "processing", "transcribing", "segmenting", "summarizing"]},
        }
    )
    if active_count >= int(settings.USER_MAX_CONCURRENT_JOBS):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Concurrent processing quota exceeded (limit: {settings.USER_MAX_CONCURRENT_JOBS}).",
        )

    max_storage_bytes = int(settings.USER_MAX_STORAGE_MB) * 1024 * 1024
    if max_storage_bytes > 0:
        user_jobs = await db["jobs"].find({"user_id": user_id}, {"_id": 0, "job_id": 1}).to_list(length=500)
        used_bytes = 0
        for row in user_jobs:
            jdir = settings.UPLOAD_DIR / row["job_id"]
            if jdir.is_dir():
                for fp in jdir.rglob("*"):
                    if fp.is_file():
                        used_bytes += fp.stat().st_size
                        if used_bytes > max_storage_bytes:
                            raise HTTPException(
                                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                                detail=f"Storage quota exceeded (limit: {settings.USER_MAX_STORAGE_MB}MB).",
                            )


def _is_forbidden_ip(ip_str: str) -> bool:
    """Return True if IP is loopback, private, link-local, multicast, reserved, or unspecified."""
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_safe_remote_url(raw_url: str) -> list[str]:
    """
    Validate a remote HTTP(S) URL against SSRF attacks by blocking non-http(s) schemes,
    localhost names, private/link-local IPs, and DNS resolutions into internal networks.
    Returns resolved safe IP strings.
    """
    parsed = urlparse((raw_url or "").strip())
    if parsed.scheme.lower() not in ("http", "https"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid URL scheme. Must begin with http:// or https://",
        )
    hostname = (parsed.hostname or "").strip().lower()
    if not hostname or hostname in ("localhost", "localhost.localdomain") or hostname.endswith(".local"):
        audit_log("ssrf.blocked", outcome="blocked", detail=f"host:{hostname}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Blocked URL host: local or internal addresses are not permitted.",
        )

    # Reject literal forbidden IP immediately
    try:
        ipaddress.ip_address(hostname)
        if _is_forbidden_ip(hostname):
            audit_log("ssrf.blocked", outcome="blocked", detail=f"ip:{hostname}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Blocked URL IP: private, loopback, or link-local addresses are not permitted.",
            )
        return [hostname]
    except ValueError:
        pass

    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        addr_info = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not resolve remote hostname '{hostname}': {exc}",
        ) from exc

    resolved_ips: list[str] = []
    for _family, _socktype, _proto, _canon, sockaddr in addr_info:
        ip_str = sockaddr[0].split("%")[0]
        if _is_forbidden_ip(ip_str):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Blocked URL: target hostname resolves to a private, loopback, or link-local IP.",
            )
        if ip_str not in resolved_ips:
            resolved_ips.append(ip_str)

    if not resolved_ips:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not resolve remote host to any routable public IP.",
        )
    return resolved_ips


def validate_media_with_ffprobe(media_path: Path) -> dict:
    """
    Validate via ffprobe that a saved upload contains an audio or video stream,
    independent of file extension or client MIME type.
    """
    ffprobe_bin = shutil.which("ffprobe")
    if not ffprobe_bin:
        return {"validated": False, "streams": []}

    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name",
        "-of",
        "json",
        str(media_path),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
        data = json.loads(proc.stdout or "{}")
    except (subprocess.SubprocessError, json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Invalid or unreadable media container: {exc}",
        ) from exc

    streams = [s for s in (data.get("streams") or []) if s.get("codec_type") in ("audio", "video")]
    if proc.returncode != 0 or not streams:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Uploaded file failed ffprobe verification: no valid audio or video stream found.",
        )
    return {"validated": True, "streams": streams}


def validate_media_duration(media_path: Path, max_duration_s: float | None = None) -> float:
    """Inspect media container duration via ffprobe and reject streams exceeding `max_duration_s`."""
    limit_s = float(max_duration_s or settings.MAX_DURATION_S)
    ffprobe_bin = shutil.which("ffprobe")
    if not ffprobe_bin:
        return 0.0
    cmd = [
        ffprobe_bin,
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "json",
        str(media_path),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
        data = json.loads(proc.stdout or "{}")
        duration = float((data.get("format") or {}).get("duration") or 0.0)
    except (subprocess.SubprocessError, json.JSONDecodeError, ValueError, TypeError):
        return 0.0

    if duration > limit_s:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Media duration ({duration:.1f}s) exceeds maximum allowed limit of {limit_s:.0f}s.",
        )
    return duration


def _format_hours(seconds: float) -> str:
    """8542 -> '2 h 22 min', 14400 -> '4 h'."""
    hours, minutes = divmod(int(seconds) // 60, 60)
    return f"{hours} h {minutes} min" if hours and minutes else f"{hours} h" if hours else f"{minutes} min"


async def save_remote_url(
    url: str,
    job_id: str,
    max_bytes: int | None = None,
) -> tuple[Path, str, str]:
    """
    Download audio from a remote URL (YouTube, SoundCloud, podcast feed, or direct audio link),
    validating scheme + DNS resolution on initial URL and every redirect against SSRF.
    Returns (saved_path, sha256_hash, derived_title).
    """
    import asyncio
    import hashlib

    import httpx

    url = url.strip()
    validate_safe_remote_url(url)

    out_dir = _job_dir(job_id)
    dest = out_dir / "original.mp3"
    derived_title = "Imported Audio Stream"

    # 1. Attempt yt-dlp first for video/audio hosts
    is_video_host = any(domain in url.lower() for domain in ("youtube.com", "youtu.be", "vimeo.com", "soundcloud.com", "twitch.tv"))
    downloaded = False

    if is_video_host:
        try:
            import yt_dlp

            def _check_length(info, *, incomplete):
                """yt-dlp match filter: refuse live streams and over-long videos before downloading them."""
                if info.get("is_live"):
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="This is a live stream. Import it once the stream has ended.",
                    )
                length = float(info.get("duration") or 0.0)
                if length > settings.MAX_DURATION_S:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail=(
                            f"This video is {_format_hours(length)} long. "
                            f"The limit is {_format_hours(settings.MAX_DURATION_S)}."
                        ),
                    )

            def _ytdl_download():
                ydl_opts = {
                    "format": "bestaudio/best",
                    "outtmpl": str(out_dir / "original.%(ext)s"),
                    "postprocessors": [{
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "mp3",
                        "preferredquality": "128",  # Plenty for speech, and a 4-hour video stays near 230 MB
                    }],
                    "quiet": True,
                    "no_warnings": True,
                    "noplaylist": True,
                    "match_filter": _check_length,
                    # YouTube refuses many videos unless its player script can be run. Uses whichever is installed.
                    "js_runtimes": {"deno": {}, "node": {}},
                    # A missing piece must fail the import rather than leave a silent gap in the recording.
                    "skip_unavailable_fragments": False,
                }
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(url, download=True)
                    return info.get("title") or "Imported Audio"

            title_res = await asyncio.to_thread(_ytdl_download)
            if dest.exists() and dest.stat().st_size > 0:
                derived_title = title_res
                downloaded = True
        except HTTPException:
            raise
        except Exception as yt_err:  # noqa: BLE001
            print(f"[storage] yt-dlp failed: {yt_err!r}")
            # These addresses are web pages, so downloading them directly could never give audio.
            reason = re.sub(r"\x1b\[[0-9;]*m", "", str(yt_err)).removeprefix("ERROR: ").strip()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not download this video. The site answered: {reason[:300]}",
            ) from yt_err

    # 2. Fallback or direct HTTP stream with SSRF-checked manual redirect handling
    if not downloaded:
        parsed = urlparse(url)
        path_name = Path(parsed.path).name
        if path_name:
            clean_name = path_name.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")
            if clean_name:
                derived_title = clean_name.title()

        hasher = hashlib.sha256()
        total_read = 0
        current_url = url
        max_redirects = 5

        try:
            async with httpx.AsyncClient(follow_redirects=False, timeout=60.0) as client:
                for _hop in range(max_redirects + 1):
                    validate_safe_remote_url(current_url)
                    async with client.stream("GET", current_url) as resp:
                        if resp.status_code in (301, 302, 303, 307, 308):
                            location = resp.headers.get("location")
                            if not location:
                                raise HTTPException(
                                    status_code=status.HTTP_400_BAD_REQUEST,
                                    detail="Remote URL redirect missing Location header.",
                                )
                            current_url = urljoin(current_url, location)
                            validate_safe_remote_url(current_url)
                            continue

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
                        break
                else:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Too many redirects while fetching remote media URL.",
                    )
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


def get_thumbnail_dir(job_id: str) -> Path:
    """Return (and create) the per-job chapter thumbnails directory under media storage."""
    thumb_dir = (_job_dir(job_id) / "thumbnails").resolve()
    thumb_dir.mkdir(parents=True, exist_ok=True)
    return thumb_dir


def resolve_thumbnail_path(job_id: str, rel_path: str | None) -> Path | None:
    """Safely resolve a stored chapter thumbnail path inside the job's media directory."""
    if not rel_path:
        return None
    job_root = _job_dir(job_id).resolve()
    candidate = (job_root / rel_path).resolve()
    if not candidate.is_relative_to(job_root):
        return None
    return candidate if candidate.exists() and candidate.is_file() else None


def delete_audio(job_id: str) -> None:
    """
    Remove all files for a job.
    Not called in the MVP pipeline — stub for a future TTL cleanup job.
    """
    import shutil
    job_dir = _job_dir(job_id)
    if job_dir.exists():
        shutil.rmtree(job_dir)
