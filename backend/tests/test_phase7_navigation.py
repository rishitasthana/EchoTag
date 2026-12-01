"""
EchoTag — Phase 7 Tests:
- On-demand audio/video clips (POST /jobs/{id}/clips): 401/403/404/422, 10-min limit, video-on-audio reject, ffmpeg extract & temp cleanup
- Density heatmap (`density_series` per 30s window & per chapter)
- Topic playlists CRUD (POST/GET/DELETE /playlists) & semantic chapter ordering + user isolation
- Recording comparison (POST /compare): 401/403/404/422, aligned chapters, shared/unique topics & diff_summary
"""
from __future__ import annotations

import asyncio
import math
import shutil
import struct
import tempfile
import uuid
import wave
from pathlib import Path

from app.core.config import settings
from app.core.database import get_database
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    update_job_results,
    update_job_status,
    update_job_transcript,
)
from app.models.user import create_user
from fastapi.testclient import TestClient
from pipeline.density import compute_density_series
from pipeline.embeddings import compute_embeddings

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _write_tone_wav(path: Path, duration_s: float = 6.0, sample_rate: int = 16000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = int(duration_s * sample_rate)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        samples = [int(8000 * math.sin(2.0 * math.pi * 440.0 * (i / sample_rate))) for i in range(frames)]
        wf.writeframes(struct.pack("<" + "h" * frames, *samples))


def test_clips_endpoint_auth_validation_ffmpeg_and_cleanup():
    """Verify POST /jobs/{id}/clips auth, 10-min max cap, video guard, ffmpeg extract, and temp cleanup."""

    async def _setup():
        owner = await create_user(email=f"clip_o_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Clip O")
        other = await create_user(email=f"clip_x_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Clip X")
        jid = await create_job("clip_source.wav", "original.wav", user_id=owner["user_id"], title="Clip Session")
        _write_tone_wav(settings.UPLOAD_DIR / jid / "original.wav", duration_s=6.0)
        await update_job_transcript(jid, [{"start": 0.0, "end": 6.0, "speaker": "Host", "text": "Testing ffmpeg clips."}])
        await update_job_results(jid, [{"chapter_id": "ch-0", "start": 0.0, "end": 6.0, "title": "Intro", "summary": "Intro clip.", "sentence_indices": [0]}], [], [])
        await update_job_status(jid, "done")
        return owner, other, jid

    owner, other, job_id = run_async(_setup())
    hdr_o = {"Authorization": f"Bearer {create_access_token({'sub': owner['user_id'], 'email': owner['email']})}"}
    hdr_x = {"Authorization": f"Bearer {create_access_token({'sub': other['user_id'], 'email': other['email']})}"}

    try:
        url = f"/api/v1/jobs/{job_id}/clips"
        assert client.post(url, json={"start": 0.0, "end": 3.0, "format": "audio"}).status_code == 401
        assert client.post(url, headers=hdr_x, json={"start": 0.0, "end": 3.0, "format": "audio"}).status_code == 403
        assert client.post("/api/v1/jobs/missing-job/clips", headers=hdr_o, json={"start": 0.0, "end": 3.0, "format": "audio"}).status_code == 404

        # Validation: negative start, end <= start, > 600s, video format on WAV
        assert client.post(url, headers=hdr_o, json={"start": -1.0, "end": 2.0, "format": "audio"}).status_code == 422
        assert client.post(url, headers=hdr_o, json={"start": 4.0, "end": 4.0, "format": "audio"}).status_code == 422
        assert client.post(url, headers=hdr_o, json={"start": 0.0, "end": 601.0, "format": "audio"}).status_code == 422
        assert client.post(url, headers=hdr_o, json={"start": 0.0, "end": 3.0, "format": "video"}).status_code == 422

        before_tmp = set(Path(tempfile.gettempdir()).glob("echotag_clip_*"))
        res = client.post(url, headers=hdr_o, json={"start": 1.0, "end": 4.0, "format": "audio"})
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("audio/mpeg")
        assert len(res.content) > 500
        after_tmp = set(Path(tempfile.gettempdir()).glob("echotag_clip_*"))
        assert after_tmp - before_tmp == set()  # Temporary directory cleaned up unconditionally
    finally:
        async def _clean():
            await delete_job(job_id)
            shutil.rmtree(settings.UPLOAD_DIR / job_id, ignore_errors=True)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [owner["user_id"], other["user_id"]]}})
        run_async(_clean())


def test_density_series_and_compare_and_playlists():
    """Verify density_series windows, /playlists CRUD + isolation, and /compare alignment + diff."""

    async def _setup():
        u_a = await create_user(email=f"p7_a_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="P7 A")
        u_b = await create_user(email=f"p7_b_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="P7 B")

        j_a1 = await create_job("voice_pipeline_a.wav", "orig.wav", user_id=u_a["user_id"], title="Voice AI Pipeline Deep Dive")
        j_a2 = await create_job("systems_latency_b.wav", "orig.wav", user_id=u_a["user_id"], title="Edge Latency & Product Launch")
        j_b = await create_job("private_b.wav", "orig.wav", user_id=u_b["user_id"], title="Private User B Recording")

        tr_a1 = [
            {"start": 2.0, "end": 20.0, "speaker": "Host", "text": "Um okay just quick hello intro."},
            {"start": 32.0, "end": 58.0, "speaker": "Host", "text": "Quantizing Faster Whisper models with INT8 arithmetic accelerates speech transcription and minimizes cold-start latency overhead dramatically across CPUs."},
        ]
        ch_a1 = [
            {"chapter_id": "a1-0", "start": 0.0, "end": 30.0, "title": "Opening Welcome", "summary": "Short opening remarks.", "sentence_indices": [0]},
            {"chapter_id": "a1-1", "start": 30.0, "end": 60.0, "title": "INT8 Faster-Whisper Quantization", "summary": "Detailed breakdown of INT8 Whisper latency caching.", "sentence_indices": [1]},
        ]
        tr_a1, ch_a1 = compute_embeddings(tr_a1, ch_a1)
        ds_a1 = compute_density_series(ch_a1, tr_a1, duration=60.0)
        await update_job_transcript(j_a1, tr_a1)
        await update_job_results(j_a1, ch_a1, [], [], tags=["Artificial Intelligence", "Systems"], density_series=ds_a1)
        await update_job_status(j_a1, "done")

        tr_a2 = [
            {"start": 0.0, "end": 28.0, "speaker": "Guest", "text": "Faster Whisper INT8 quantization caching slashes latency under 150ms for voice assistants."},
            {"start": 28.0, "end": 55.0, "speaker": "Guest", "text": "Customer pricing tiers and Figma onboarding flows launch next quarter."},
        ]
        ch_a2 = [
            {"chapter_id": "a2-0", "start": 0.0, "end": 28.0, "title": "Edge ASR Caching Optimization", "summary": "Low-latency INT8 Faster-Whisper optimization.", "sentence_indices": [0]},
            {"chapter_id": "a2-1", "start": 28.0, "end": 55.0, "title": "Product Pricing & Onboarding", "summary": "Launch plan for SaaS pricing tiers.", "sentence_indices": [1]},
        ]
        tr_a2, ch_a2 = compute_embeddings(tr_a2, ch_a2)
        ds_a2 = compute_density_series(ch_a2, tr_a2, duration=55.0)
        await update_job_transcript(j_a2, tr_a2)
        await update_job_results(j_a2, ch_a2, [], [], tags=["Artificial Intelligence", "Product"], density_series=ds_a2)
        await update_job_status(j_a2, "done")

        await update_job_transcript(j_b, [{"start": 0.0, "end": 10.0, "speaker": "B", "text": "Private board memo."}])
        await update_job_results(j_b, [{"chapter_id": "b-0", "start": 0.0, "end": 10.0, "title": "Private", "summary": "Secret.", "sentence_indices": [0]}], [], [])
        await update_job_status(j_b, "done")
        return u_a, u_b, j_a1, j_a2, j_b

    u_a, u_b, j_a1, j_a2, j_b = run_async(_setup())
    hdr_a = {"Authorization": f"Bearer {create_access_token({'sub': u_a['user_id'], 'email': u_a['email']})}"}
    hdr_b = {"Authorization": f"Bearer {create_access_token({'sub': u_b['user_id'], 'email': u_b['email']})}"}

    playlist_id = None
    try:
        # 1. Density heatmap present on job results & peak points to dense second window
        res_a1 = client.get(f"/api/v1/results/{j_a1}", headers=hdr_a).json()
        ds = res_a1["density_series"]
        assert len(ds["windows"]) == 2
        assert len(ds["chapters"]) == 2
        assert ds["peak"]["start"] == 30.0
        assert ds["peak"]["score"] == 100

        # 2. Topic playlists auth, 422, semantic ordering, user isolation, delete
        assert client.post("/api/v1/playlists", json={"query": "INT8 latency"}).status_code == 401
        assert client.get("/api/v1/playlists").status_code == 401
        assert client.post("/api/v1/playlists", headers=hdr_a, json={"query": "   "}).status_code == 422

        pl_res = client.post(
            "/api/v1/playlists",
            headers=hdr_a,
            json={"query": "INT8 Faster-Whisper latency optimization", "title": "ASR Study Queue"},
        )
        assert pl_res.status_code == 201
        pl_data = pl_res.json()
        playlist_id = pl_data["playlist_id"]
        assert pl_data["title"] == "ASR Study Queue"
        assert len(pl_data["clips"]) >= 1
        assert all(c["job_id"] in (j_a1, j_a2) for c in pl_data["clips"])
        assert all(c["end"] > c["start"] for c in pl_data["clips"])

        list_a = client.get("/api/v1/playlists", headers=hdr_a).json()["playlists"]
        assert any(p["playlist_id"] == playlist_id for p in list_a)
        assert client.get("/api/v1/playlists", headers=hdr_b).json()["playlists"] == []
        assert client.get(f"/api/v1/playlists/{playlist_id}", headers=hdr_b).status_code == 404
        assert client.delete(f"/api/v1/playlists/{playlist_id}", headers=hdr_b).status_code == 404

        assert client.delete(f"/api/v1/playlists/{playlist_id}", headers=hdr_a).status_code == 200
        assert client.get(f"/api/v1/playlists/{playlist_id}", headers=hdr_a).status_code == 404
        playlist_id = None

        # 3. Compare two recordings auth, 403/404/422, shared/unique topics, aligned chapters
        assert client.post("/api/v1/compare", json={"a": j_a1, "b": j_a2}).status_code == 401
        assert client.post("/api/v1/compare", headers=hdr_a, json={"a": j_a1, "b": j_a1}).status_code == 422
        assert client.post("/api/v1/compare", headers=hdr_a, json={"a": j_a1, "b": "nonexistent"}).status_code == 404
        assert client.post("/api/v1/compare", headers=hdr_a, json={"a": j_a1, "b": j_b}).status_code == 403

        cmp_res = client.post("/api/v1/compare", headers=hdr_a, json={"a": j_a1, "b": j_a2})
        assert cmp_res.status_code == 200
        cmp_data = cmp_res.json()
        assert "Artificial Intelligence" in cmp_data["shared_topics"]
        assert len(cmp_data["aligned_chapters"]) >= 1
        top_pair = cmp_data["aligned_chapters"][0]
        assert top_pair["similarity"] >= 0.45
        assert cmp_data["diff_summary"]
    finally:
        async def _clean():
            await delete_job(j_a1)
            await delete_job(j_a2)
            await delete_job(j_b)
            db = get_database()
            if playlist_id:
                await db["playlists"].delete_one({"playlist_id": playlist_id})
            await db["users"].delete_many({"user_id": {"$in": [u_a["user_id"], u_b["user_id"]]}})
        run_async(_clean())
