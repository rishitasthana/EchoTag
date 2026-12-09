"""Regression test: live capture, RSS, and watch-folder ingestion store basename original_path matching worker layout."""
from __future__ import annotations

import asyncio
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from app.api.v1 import routes as routes_mod
from app.services import rss_feeds


def test_finalize_live_wav_job_stores_basename_original_path(tmp_path: Path) -> None:
    inserted_docs: list[dict] = []

    async def _fake_insert(doc: dict):
        inserted_docs.append(doc)
        return MagicMock()

    fake_col = MagicMock()
    fake_col.insert_one = AsyncMock(side_effect=_fake_insert)

    pcm = b"\x00\x00" * 16000  # 1s 16kHz Int16 mono
    with (
        patch("app.api.v1.routes.settings.UPLOAD_DIR", tmp_path),
        patch("app.api.v1.routes.validate_media_with_ffprobe", return_value={"streams": []}),
        patch("app.api.v1.routes.get_database", return_value={"jobs": fake_col}),
        patch("app.api.v1.routes._dispatch_task"),
    ):
        job_id, dur = asyncio.run(
            routes_mod._finalize_live_wav_job(pcm, "user-live-1", 16000, "overview", "Live Test")
        )

    assert dur == 1.0
    assert inserted_docs
    orig_path = inserted_docs[0]["original_path"]
    assert orig_path == "original.wav"
    assert (tmp_path / job_id / orig_path).is_file()


def test_watch_directory_stores_basename_original_path(tmp_path: Path) -> None:
    watch_dir = tmp_path / "watch"
    uploads_dir = tmp_path / "uploads"
    watch_dir.mkdir()
    uploads_dir.mkdir()
    sample = watch_dir / "clip.mp3"
    sample.write_bytes(b"FAKE-MP3-TEST")

    inserted_docs: list[dict] = []

    async def _fake_insert(doc: dict):
        inserted_docs.append(doc)
        return MagicMock()

    fake_col = MagicMock()
    fake_col.insert_one = AsyncMock(side_effect=_fake_insert)

    def _fake_audio_path(job_id: str, filename: str) -> Path:
        return uploads_dir / job_id / filename

    with (
        patch("app.services.rss_feeds.settings.WATCH_DIR", str(watch_dir)),
        patch("app.services.rss_feeds.settings.UPLOAD_DIR", uploads_dir),
        patch("app.services.rss_feeds.get_audio_path", side_effect=_fake_audio_path),
        patch("app.services.rss_feeds.has_watch_file_been_ingested", new=AsyncMock(return_value=False)),
        patch("app.services.rss_feeds.mark_watch_file_ingested", new=AsyncMock()),
        patch("app.services.rss_feeds.validate_media_with_ffprobe", return_value={"streams": []}),
        patch("app.services.rss_feeds.validate_media_duration", return_value=1.0),
        patch("app.services.rss_feeds.get_database", return_value={"jobs": fake_col}),
        patch("app.services.rss_feeds._enqueue_job_async"),
    ):
        res = asyncio.run(rss_feeds.poll_watch_directory())

    assert len(res["ingested"]) == 1
    assert inserted_docs
    doc = inserted_docs[0]
    assert doc["original_path"] == "original.mp3"
    assert (uploads_dir / doc["job_id"] / doc["original_path"]).is_file()
