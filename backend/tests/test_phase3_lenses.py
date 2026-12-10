"""
EchoTag — Phase 3 Tests:
- Demo account auto-seeding (idempotent, never empty)
- Upload pipeline options validation (output_lens & generate_lens_now)
- Semantic search chapter-level hits, deep-link timestamps, auth & per-user isolation
"""
from __future__ import annotations

import asyncio
import io
import json
import shutil
import struct
import uuid
import wave
from unittest.mock import patch

from app.core.config import settings
from app.core.database import get_database
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    get_job,
    update_job_results,
    update_job_status,
    update_job_transcript,
)
from app.models.user import create_user
from app.services.demo_seed import ensure_demo_recording
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _tiny_wav_bytes(duration_s: float = 0.25, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = int(duration_s * sample_rate)
        wf.writeframes(struct.pack("<" + "h" * frames, *([0] * frames)))
    return buf.getvalue()


def test_demo_login_and_idempotent_seeding():
    """POST /api/v1/auth/demo returns a user with at least one done recording; empty users get seeded cleanly."""
    temp_uid = f"demo-test-{uuid.uuid4().hex[:10]}"

    async def _seed_and_check():
        try:
            seeded = await ensure_demo_recording(temp_uid)
            assert seeded is not None
            assert seeded["status"] == "done"
            assert seeded["lens"] == "overview"
            assert "overview" in seeded["lens_outputs"]
            assert len(seeded["chapters"]) >= 2
            wav_file = settings.UPLOAD_DIR / seeded["job_id"] / "original.wav"
            assert wav_file.exists()

            # Calling again must be idempotent (no duplicate or error)
            second = await ensure_demo_recording(temp_uid)
            assert second is None

            db = get_database()
            count = await db["jobs"].count_documents({"user_id": temp_uid, "status": "done"})
            assert count == 1
        finally:
            await delete_job(f"demo-neural-systems-{temp_uid[:8]}")
            shutil.rmtree(settings.UPLOAD_DIR / f"demo-neural-systems-{temp_uid[:8]}", ignore_errors=True)

    run_async(_seed_and_check())

    demo_res = client.post("/api/v1/auth/demo")
    assert demo_res.status_code == 200
    demo_data = demo_res.json()
    token = demo_data["access_token"]
    jobs_res = client.get("/api/v1/jobs", headers={"Authorization": f"Bearer {token}"})
    assert jobs_res.status_code == 200
    jobs = jobs_res.json()["jobs"]
    assert any(j["status"] == "done" for j in jobs)


def test_upload_stores_output_lens_and_generate_flag_and_rejects_bad_lens():
    """Upload validates PipelineOptions (`output_lens` + `generate_lens_now`) and rejects invalid lens."""

    async def _setup_user():
        return await create_user(
            email=f"upload_lens_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Upload Lens User",
        )

    user = run_async(_setup_user())
    token = create_access_token({"sub": user["user_id"], "email": user["email"]})
    headers = {"Authorization": f"Bearer {token}"}
    created_job_id = None

    try:
        wav_data = _tiny_wav_bytes()

        # Invalid output_lens -> 422
        bad_res = client.post(
            "/api/v1/upload",
            headers=headers,
            files={"file": ("sample.wav", wav_data, "audio/wav")},
            data={"options": json.dumps({"output_lens": "invalid_lens"}), "force": "true"},
        )
        assert bad_res.status_code == 422

        # Valid meeting lens + generate_lens_now=True -> 202
        with patch("app.api.v1.routes._dispatch_task"):
            ok_res = client.post(
                "/api/v1/upload",
                headers=headers,
                files={"file": ("meeting_sync.wav", wav_data, "audio/wav")},
                data={
                    "options": json.dumps({
                        "whisper_model": "base",
                        "output_lens": "meeting",
                        "generate_lens_now": True,
                    }),
                    "force": "true",
                },
            )
        assert ok_res.status_code == 202
        created_job_id = ok_res.json()["job_id"]

        stored = run_async(get_job(created_job_id))
        assert stored is not None
        assert stored["lens"] == "meeting"
        assert stored["options"]["output_lens"] == "meeting"
        assert stored["options"]["generate_lens_now"] is True
        assert stored["options"]["whisper_model"] == "base"
    finally:
        async def _cleanup():
            if created_job_id:
                await delete_job(created_job_id)
                shutil.rmtree(settings.UPLOAD_DIR / created_job_id, ignore_errors=True)
            db = get_database()
            await db["users"].delete_one({"user_id": user["user_id"]})

        run_async(_cleanup())


def test_search_auth_isolation_and_chapter_hits():
    """Search requires auth (401), validates non-empty query (422), and isolates chapter hits per user."""

    # 1. Signed-out rejected with 401
    assert client.get("/api/v1/search", params={"q": "latency"}).status_code == 401

    async def _setup():
        u_a = await create_user(
            email=f"search_a_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Search Owner A",
        )
        u_b = await create_user(
            email=f"search_b_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Search Owner B",
        )
        j_a = await create_job("quantized_asr.wav", "orig.wav", user_id=u_a["user_id"], title="Quantized Edge ASR")
        j_b = await create_job("board_review.wav", "orig.wav", user_id=u_b["user_id"], title="Quarterly Finance Review")

        await update_job_transcript(j_a, [
            {"start": 12.0, "end": 22.0, "speaker": "Host", "text": "INT8 quantized Faster Whisper caching reduces cold-start latency."},
        ])
        await update_job_results(
            j_a,
            [
                {
                    "chapter_id": "ch-quant",
                    "start": 12.0,
                    "end": 22.0,
                    "title": "Quantization Caching Strategy",
                    "summary": "Explains INT8 quantized Faster Whisper caching and latency gains.",
                    "sentence_indices": [0],
                }
            ],
            [],
            [],
        )
        await update_job_status(j_a, "done")

        await update_job_transcript(j_b, [
            {"start": 5.0, "end": 15.0, "speaker": "CFO", "text": "Board approved Q4 fiscal budget allocations yesterday."},
        ])
        await update_job_results(
            j_b,
            [
                {
                    "chapter_id": "ch-fin",
                    "start": 5.0,
                    "end": 15.0,
                    "title": "Q4 Budget Approvals",
                    "summary": "Review of quarterly departmental allocations.",
                    "sentence_indices": [0],
                }
            ],
            [],
            [],
        )
        await update_job_status(j_b, "done")
        return u_a, u_b, j_a, j_b

    user_a, user_b, job_a, job_b = run_async(_setup())
    tok_a = create_access_token({"sub": user_a["user_id"], "email": user_a["email"]})
    tok_b = create_access_token({"sub": user_b["user_id"], "email": user_b["email"]})

    try:
        # 2. Empty query validation -> 422
        empty_res = client.get("/api/v1/search", params={"q": ""}, headers={"Authorization": f"Bearer {tok_a}"})
        assert empty_res.status_code == 422

        # 3. User A receives chapter hit with chapter_title, timestamp & recording_title, never User B's job
        res_a = client.get(
            "/api/v1/search",
            params={"q": "Quantization Caching Strategy"},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert res_a.status_code == 200
        hits_a = res_a.json()["results"]
        assert len(hits_a) >= 1
        assert all(hit["job_id"] == job_a for hit in hits_a)
        chapter_hits = [h for h in hits_a if h["type"] == "chapter"]
        assert len(chapter_hits) >= 1
        assert chapter_hits[0]["chapter_title"] == "Quantization Caching Strategy"
        assert chapter_hits[0]["recording_title"] == "Quantized Edge ASR"
        assert chapter_hits[0]["timestamp"] == 12.0

        # 4. User B cannot see User A's recordings
        res_b = client.get(
            "/api/v1/search",
            params={"q": "Quantization Caching Strategy"},
            headers={"Authorization": f"Bearer {tok_b}"},
        )
        assert res_b.status_code == 200
        hits_b = res_b.json()["results"]
        assert all(hit["job_id"] != job_a for hit in hits_b)
    finally:
        async def _cleanup():
            await delete_job(job_a)
            await delete_job(job_b)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [user_a["user_id"], user_b["user_id"]]}})

        run_async(_cleanup())
