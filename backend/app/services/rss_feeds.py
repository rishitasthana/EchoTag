"""
EchoTag — Podcast RSS Subscription Poller & Optional WATCH_DIR Ingestion (Phase 9).

Uses `feedparser` with SSRF validation, `guid + SHA-256` deduplication, per-user
feed/episode caps, size/duration guards, and `ffprobe` media validation.
"""
from __future__ import annotations

import hashlib
import shutil
import uuid
from pathlib import Path
from urllib.parse import urlparse

import feedparser
import httpx
from app.core.config import settings
from app.core.database import get_database
from app.core.storage import (
    get_audio_path,
    validate_media_duration,
    validate_media_with_ffprobe,
    validate_safe_remote_url,
)
from app.models.job import _new_job_doc
from app.models.subscription import (
    get_subscription_raw,
    has_watch_file_been_ingested,
    list_subscriptions,
    mark_watch_file_ingested,
    update_subscription_poll_state,
)

_ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac", ".opus", ".mp4", ".webm", ".mkv", ".mov"}
_MAX_FEED_BYTES = 5 * 1024 * 1024


def compute_episode_dedupe_key(guid: str, audio_url: str) -> str:
    """Compute stable dedupe token combining episode GUID and SHA-256 digest."""
    clean_guid = (guid or audio_url or "").strip()
    digest = hashlib.sha256(f"{clean_guid}|{audio_url.strip()}".encode()).hexdigest()[:16]
    return f"{clean_guid}::{digest}"


def parse_rss_episodes(xml_text: str) -> tuple[str, list[dict]]:
    """
    Parse raw RSS/Atom XML into `(feed_title, episodes)` where each episode has
    `guid`, `title`, `audio_url`, `dedupe_key`, `declared_bytes`, and `duration_s`.
    """
    parsed = feedparser.parse(xml_text or "")
    feed_title = (getattr(parsed.feed, "title", None) or "").strip()
    episodes: list[dict] = []

    for entry in getattr(parsed, "entries", []) or []:
        audio_url = ""
        declared_bytes = 0
        for enc in entry.get("enclosures") or []:
            href = (enc.get("href") or enc.get("url") or "").strip()
            enc_type = (enc.get("type") or "").lower()
            if href and (enc_type.startswith(("audio/", "video/")) or not enc_type):
                audio_url = href
                try:
                    declared_bytes = int(enc.get("length") or 0)
                except (TypeError, ValueError):
                    declared_bytes = 0
                break
        if not audio_url:
            for lnk in entry.get("links") or []:
                if lnk.get("rel") == "enclosure" and lnk.get("href"):
                    audio_url = str(lnk["href"]).strip()
                    break
        if not audio_url:
            continue

        guid = str(entry.get("id") or entry.get("guid") or audio_url).strip()
        ep_title = str(entry.get("title") or "Podcast Episode").strip()

        # Parse itunes:duration if present
        duration_s = 0.0
        raw_dur = entry.get("itunes_duration")
        if isinstance(raw_dur, str) and ":" in raw_dur:
            parts = [p for p in raw_dur.strip().split(":") if p.isdigit()]
            if len(parts) == 2:
                duration_s = int(parts[0]) * 60 + int(parts[1])
            elif len(parts) == 3:
                duration_s = int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
        elif raw_dur is not None:
            try:
                duration_s = float(raw_dur)
            except (TypeError, ValueError):
                duration_s = 0.0

        episodes.append({
            "guid": guid,
            "title": ep_title,
            "audio_url": audio_url,
            "dedupe_key": compute_episode_dedupe_key(guid, audio_url),
            "declared_bytes": declared_bytes,
            "duration_s": duration_s,
        })

    return feed_title, episodes


async def _fetch_ssrf_safe_bytes(url: str, max_bytes: int, timeout_s: float = 20.0) -> bytes:
    validate_safe_remote_url(url)
    async with httpx.AsyncClient(timeout=timeout_s, follow_redirects=False) as client:
        resp = await client.get(url)
        if resp.is_redirect and "location" in resp.headers:
            next_url = resp.headers["location"]
            validate_safe_remote_url(next_url)
            resp = await client.get(next_url)
        resp.raise_for_status()
        cl = resp.headers.get("content-length")
        if cl and int(cl) > max_bytes:
            raise ValueError(f"Remote payload exceeds {max_bytes} byte limit.")
        data = resp.content
        if len(data) > max_bytes:
            raise ValueError(f"Remote payload exceeds {max_bytes} byte limit.")
        return data


def _enqueue_job_async(job_id: str, abs_path: str = "", options: dict | None = None, audio_hash: str = "") -> None:
    try:
        from app.worker.tasks import process_audio_task

        process_audio_task.delay(job_id)
    except Exception as exc:  # noqa: BLE001
        print(f"[rss] Deferred task enqueue for {job_id}: {exc}")


async def check_rss_subscription(
    sub_id: str,
    *,
    feed_xml_override: str | None = None,
    enqueue_jobs: bool = True,
) -> dict:
    """
    Poll one RSS subscription, ingest up to `RSS_MAX_EPISODES_PER_POLL` unseen episodes
    after SSRF, size, duration, and ffprobe checks, and persist dedupe keys.
    """
    sub = await get_subscription_raw(sub_id)
    if not sub:
        return {"sub_id": sub_id, "ingested": [], "skipped": 0, "error": "Subscription not found."}

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    seen = set(sub.get("seen_episodes") or [])

    try:
        if feed_xml_override is not None:
            xml_text = feed_xml_override
        else:
            raw_feed = await _fetch_ssrf_safe_bytes(sub["feed_url"], max_bytes=_MAX_FEED_BYTES, timeout_s=15.0)
            xml_text = raw_feed.decode("utf-8", errors="ignore")
    except Exception as exc:  # noqa: BLE001
        err_msg = str(getattr(exc, "detail", exc))
        await update_subscription_poll_state(sub_id, last_error=err_msg)
        return {"sub_id": sub_id, "ingested": [], "skipped": 0, "error": err_msg}

    feed_title, episodes = parse_rss_episodes(xml_text)
    ingested_jobs: list[dict] = []
    new_seen_keys: list[str] = []
    skipped_count = 0

    for ep in episodes:
        if len(ingested_jobs) >= settings.RSS_MAX_EPISODES_PER_POLL:
            break
        key = ep["dedupe_key"]
        if key in seen or key in new_seen_keys:
            skipped_count += 1
            continue

        if ep["declared_bytes"] > max_bytes:
            skipped_count += 1
            continue
        if ep["duration_s"] > settings.MAX_DURATION_S:
            skipped_count += 1
            continue

        job_id = str(uuid.uuid4())
        try:
            audio_bytes = await _fetch_ssrf_safe_bytes(ep["audio_url"], max_bytes=max_bytes, timeout_s=45.0)
            suffix = Path(urlparse(ep["audio_url"]).path).suffix.lower()
            if suffix not in _ALLOWED_AUDIO_EXTS:
                suffix = ".mp3"
            dest = (settings.UPLOAD_DIR / job_id).resolve() / f"original{suffix}"
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(audio_bytes)

            validate_media_with_ffprobe(dest)
            validate_media_duration(dest, max_duration_s=settings.MAX_DURATION_S)
            file_hash = hashlib.sha256(audio_bytes).hexdigest()

            rel_path = dest.name
            options = {
                "output_lens": sub.get("output_lens") or "podcast",
                "generate_lens_now": bool(sub.get("auto_generate_lens", True)),
                "enable_chapters": True,
                "enable_fillers": True,
            }
            safe_filename = f"{ep['title'][:80] or 'episode'}{suffix}"
            job_doc = _new_job_doc(
                job_id=job_id,
                filename=safe_filename,
                original_path=rel_path,
                file_hash=file_hash,
                user_id=sub["user_id"],
                options=options,
                title=ep["title"][:140] or None,
            )
            await get_database()["jobs"].insert_one(job_doc)
            if enqueue_jobs:
                _enqueue_job_async(job_id, str(dest), options, file_hash)
            new_seen_keys.append(key)
            ingested_jobs.append({"job_id": job_id, "title": ep["title"], "dedupe_key": key})
        except Exception:  # noqa: BLE001
            job_dir = settings.UPLOAD_DIR / job_id
            if job_dir.exists():
                shutil.rmtree(job_dir, ignore_errors=True)
            skipped_count += 1

    await update_subscription_poll_state(
        sub_id,
        title=feed_title or None,
        last_error=None,
        add_seen_keys=new_seen_keys,
        new_ingested=len(ingested_jobs),
    )
    return {
        "sub_id": sub_id,
        "feed_title": feed_title or sub.get("title"),
        "ingested": ingested_jobs,
        "skipped": skipped_count,
        "error": None,
    }


async def poll_all_rss_subscriptions() -> dict:
    """Periodic beat helper: poll all active RSS subscriptions safely."""
    subs = await list_subscriptions(user_id=None)
    results = []
    for s in subs:
        res = await check_rss_subscription(s["sub_id"], enqueue_jobs=True)
        results.append(res)
    return {"checked": len(results), "results": results}


async def poll_watch_directory(default_user_id: str | None = None) -> dict:
    """
    Optional folder ingestion poller controlled by `settings.WATCH_DIR`.
    Disabled by default when `WATCH_DIR` is blank.
    """
    raw_dir = (settings.WATCH_DIR or "").strip()
    if not raw_dir:
        return {"enabled": False, "ingested": []}

    watch_path = Path(raw_dir).resolve()
    if not watch_path.exists() or not watch_path.is_dir():
        return {"enabled": True, "ingested": [], "error": "WATCH_DIR does not exist."}

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    ingested: list[dict] = []

    for item in sorted(watch_path.iterdir()):
        if not item.is_file() or item.suffix.lower() not in _ALLOWED_AUDIO_EXTS:
            continue
        size = item.stat().st_size
        if size <= 0 or size > max_bytes:
            continue

        file_bytes = item.read_bytes()
        sha = hashlib.sha256(file_bytes).hexdigest()
        if await has_watch_file_been_ingested(sha):
            continue

        job_id = str(uuid.uuid4())
        try:
            dest = get_audio_path(job_id, f"original{item.suffix.lower()}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, dest)
            validate_media_with_ffprobe(dest)
            validate_media_duration(dest, max_duration_s=settings.MAX_DURATION_S)

            rel_path = dest.name
            options = {"output_lens": "overview", "enable_chapters": True, "enable_fillers": True}
            job_doc = _new_job_doc(
                job_id=job_id,
                filename=item.name,
                original_path=rel_path,
                file_hash=sha,
                user_id=default_user_id,
                options=options,
            )
            await get_database()["jobs"].insert_one(job_doc)
            await mark_watch_file_ingested(sha, item.name, job_id)
            _enqueue_job_async(job_id, str(dest), options, sha)
            ingested.append({"job_id": job_id, "filename": item.name})
        except Exception:  # noqa: BLE001
            sh_dir = settings.UPLOAD_DIR / job_id
            if sh_dir.exists():
                shutil.rmtree(sh_dir, ignore_errors=True)

    return {"enabled": True, "ingested": ingested}
