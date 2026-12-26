"""
EchoTag — Phase 3 tests: Upload guards (500MB limit & 4-hour duration),
Whisper translation task option, and multi-job queue consistency.
"""
import asyncio
from unittest.mock import MagicMock, patch

from app.core.config import settings
from app.core.storage import save_upload
from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    get_job,
)
from fastapi import HTTPException, UploadFile
from fastapi.testclient import TestClient
from pipeline.audio_normalizer import AudioTooLongError, normalize

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_upload_size_limit_guard():
    """save_upload raises HTTP 413 when file size exceeds MAX_UPLOAD_SIZE_MB."""
    async def _test():
        # Create a mock upload file with chunks exceeding max_bytes
        mock_file = MagicMock(spec=UploadFile)
        mock_file.filename = "huge_audio.wav"
        # Simulate two 1MB chunks where max_bytes is 1MB (1024 * 1024)
        chunks = [b"x" * (1024 * 1024), b"x" * (1024 * 1024), b""]

        async def _read(_size=None):
            if chunks:
                return chunks.pop(0)
            return b""

        mock_file.read = _read

        try:
            await save_upload(mock_file, "test-job-413", max_bytes=1024 * 1024)
            assert False, "Should have raised HTTPException 413"
        except HTTPException as exc:
            assert exc.status_code == 413
            assert f"{settings.MAX_UPLOAD_SIZE_MB}MB" in exc.detail
            assert "exceeds maximum allowed size limit" in exc.detail

    run_async(_test())


def test_audio_duration_guard():
    """normalize() raises AudioTooLongError when audio duration exceeds MAX_DURATION_S."""
    too_long = settings.MAX_DURATION_S + 300.0
    with patch("pipeline.audio_normalizer._get_duration", return_value=too_long):
        try:
            normalize("fake_path.wav", "test-job-duration")
            assert False, "Should have raised AudioTooLongError"
        except AudioTooLongError as exc:
            assert f"{settings.MAX_DURATION_S}s" in str(exc)
            assert f"{settings.MAX_DURATION_S // 3600}h" in str(exc)


def test_translation_task_option_dispatch():
    """Job options accept and store task='translate'."""
    async def _test():
        job_id = await create_job(
            filename="foreign_speech.mp3",
            options={
                "whisper_model": "base",
                "task": "translate",
                "enable_diarization": False,
            },
        )
        try:
            doc = await get_job(job_id)
            assert doc is not None
            assert doc["options"].get("task") == "translate"
            assert doc["options"].get("whisper_model") == "base"
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_multi_upload_queue_isolation():
    """Multiple concurrent jobs are created with unique IDs and clean isolated states."""
    async def _test():
        job_ids = []
        try:
            for i in range(3):
                jid = await create_job(
                    filename=f"lecture_part_{i+1}.mp3",
                    title=f"Lecture Part {i+1}",
                    options={"whisper_model": "small", "task": "transcribe"},
                )
                job_ids.append(jid)

            assert len(set(job_ids)) == 3
            for jid in job_ids:
                doc = await get_job(jid)
                assert doc is not None
                assert doc["status"] == "queued"
                assert doc["options"]["task"] == "transcribe"
        finally:
            for jid in job_ids:
                await delete_job(jid)

    run_async(_test())
