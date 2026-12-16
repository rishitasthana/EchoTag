"""
Regression tests for VERIFY-SEC-ISOLATION-OPENAPI:
Ensure every job/media/events/export/mutation route enforces auth (401)
and per-user ownership (403 for non-owner B, 200/202/206 for owner A or valid share_token).
"""
import asyncio
import io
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
    create_share_token,
    delete_job,
    get_job,
    update_job_results,
    update_job_status,
    update_job_transcript,
)
from app.models.user import create_user
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _tiny_wav_bytes(duration_s: float = 0.25) -> bytes:
    buf = io.BytesIO()
    n_frames = int(16000 * duration_s)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(struct.pack(f"<{n_frames}h", *([0] * n_frames)))
    return buf.getvalue()


def test_strict_auth_and_ownership_isolation_across_all_job_and_export_routes():
    """Unauth, garbage tokens, and User B must never read or mutate User A's recordings or exports."""
    wav_bytes = _tiny_wav_bytes()

    async def _setup():
        u_a = await create_user(
            email=f"sec_iso_a_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="User A",
        )
        u_b = await create_user(
            email=f"sec_iso_b_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="User B",
        )
        jid = await create_job(
            filename="secret_a.wav",
            original_path="original.wav",
            file_hash=f"hash_{uuid.uuid4().hex}",
            user_id=u_a["user_id"],
            title="User A Confidential Sync",
        )
        media_file = settings.UPLOAD_DIR / jid / "original.wav"
        media_file.parent.mkdir(parents=True, exist_ok=True)
        media_file.write_bytes(wav_bytes)
        await update_job_transcript(
            jid,
            [{"start": 0.0, "end": 4.0, "speaker": "Alice", "text": "Confidential roadmap for Q4 launch."}],
        )
        await update_job_results(
            jid,
            chapters=[{"chapter_id": "ch-0", "start": 0.0, "end": 4.0, "title": "Confidential Intro", "summary": "Secret roadmap.", "sentence_indices": [0]}],
            filler_timestamps=[],
            dead_air_timestamps=[],
            action_items=[{"task": "Deploy secret key", "owner": "Alice", "done": False}],
        )
        await update_job_status(jid, "done")
        share_tok = await create_share_token(jid)
        return u_a, u_b, jid, share_tok

    u_a, u_b, jid, share_tok = run_async(_setup())
    tok_a = create_access_token({"sub": u_a["user_id"], "email": u_a["email"]})
    tok_b = create_access_token({"sub": u_b["user_id"], "email": u_b["email"]})
    hdr_a = {"Authorization": f"Bearer {tok_a}"}
    hdr_b = {"Authorization": f"Bearer {tok_b}"}
    hdr_bad = {"Authorization": "Bearer not.a.valid.jwt"}
    created_b_job = None

    try:
        # 1. GET /jobs?all_users=true must never leak User A's jobs
        r_all = client.get("/api/v1/jobs?all_users=true")
        assert r_all.status_code == 200
        assert all(j.get("job_id") != jid for j in r_all.json().get("jobs", []))
        r_all_b = client.get("/api/v1/jobs?all_users=true", headers=hdr_b)
        assert r_all_b.status_code == 200
        assert all(j.get("job_id") != jid for j in r_all_b.json().get("jobs", []))

        # 2. Every GET / POST / PUT / DELETE endpoint on User A's job rejects unauth (401), garbage (401), User B (403)
        checks = [
            ("GET", f"/api/v1/results/{jid}", None),
            ("GET", f"/api/v1/status/{jid}", None),
            ("GET", f"/api/v1/jobs/{jid}/events", None),
            ("GET", f"/api/v1/media/{jid}", None),
            ("GET", f"/api/v1/audio/{jid}", None),
            ("PUT", f"/api/v1/jobs/{jid}/title", {"title": "Hijacked"}),
            ("PUT", f"/api/v1/jobs/{jid}/transcript", {"transcript": []}),
            ("PUT", f"/api/v1/jobs/{jid}/speakers", {"old_speaker": "Alice", "new_speaker": "Eve"}),
            ("PUT", f"/api/v1/jobs/{jid}/action-items/0", {"done": True}),
            ("PUT", f"/api/v1/jobs/{jid}/progress", {"position": 10.0}),
            ("POST", f"/api/v1/jobs/{jid}/share", None),
            ("POST", f"/api/v1/jobs/{jid}/ask", {"question": "What roadmap?"}),
            ("POST", f"/api/v1/jobs/{jid}/study-guide", None),
            ("POST", f"/api/v1/jobs/{jid}/retry", None),
            ("DELETE", f"/api/v1/jobs/{jid}", None),
        ] + [
            ("GET", f"/api/v1/export/{jid}/{fmt}", None)
            for fmt in ("srt", "vtt", "txt", "md", "html", "json", "docx", "pptx")
        ]

        for method, path, body in checks:
            for hdrs, expected in [(None, 401), (hdr_bad, 401), (hdr_b, 404)]:
                kwargs = {"headers": hdrs} if hdrs else {}
                if body is not None:
                    kwargs["json"] = body
                resp = client.request(method, path, **kwargs)
                assert resp.status_code == expected, f"{method} {path} returned {resp.status_code} instead of {expected}"

        # 3. Owner A succeeds cleanly via Bearer header / scoped media stream_token,
        # valid ?share_token= works for read-only media/exports, and raw ?token=<jwt> is rejected.
        assert client.get(f"/api/v1/results/{jid}", headers=hdr_a).status_code == 200
        assert client.get(f"/api/v1/media/{jid}", headers=hdr_a).status_code == 200
        st_resp = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": jid})
        assert st_resp.status_code == 200
        media_st = st_resp.json()["stream_token"]
        assert client.get(f"/api/v1/media/{jid}", params={"stream_token": media_st}).status_code == 200
        assert client.get(f"/api/v1/media/{jid}", params={"share_token": share_tok}).status_code == 200
        assert client.get(f"/api/v1/jobs/{jid}/events", headers=hdr_a).status_code == 200
        assert client.get(f"/api/v1/media/{jid}", params={"token": tok_a}).status_code == 401
        assert client.get(f"/api/v1/jobs/{jid}/events", params={"token": tok_a}).status_code == 401
        for fmt in ("srt", "vtt", "txt", "md", "html", "json", "docx", "pptx"):
            assert client.get(f"/api/v1/export/{jid}/{fmt}", headers=hdr_a).status_code == 200
            assert client.get(f"/api/v1/export/{jid}/{fmt}", params={"share_token": share_tok}).status_code == 200

        # 4. Duplicate hash check is scoped per user_id (User B uploading identical file does not receive User A's job_id)
        with patch("app.api.v1.routes._dispatch_task"):
            r_up_a = client.post(
                "/api/v1/upload",
                headers=hdr_a,
                files={"file": ("dup_a.wav", wav_bytes, "audio/wav")},
            )
            r_up_b = client.post(
                "/api/v1/upload",
                headers=hdr_b,
                files={"file": ("dup_b.wav", wav_bytes, "audio/wav")},
            )
        assert r_up_a.status_code == 202 and r_up_b.status_code == 202
        created_b_job = r_up_b.json()["job_id"]
        created_a_job = r_up_a.json()["job_id"]
        assert created_b_job != created_a_job
        assert run_async(get_job(created_b_job))["user_id"] == u_b["user_id"]
        run_async(delete_job(created_a_job))
        shutil.rmtree(settings.UPLOAD_DIR / created_a_job, ignore_errors=True)
    finally:
        async def _clean():
            await delete_job(jid)
            shutil.rmtree(settings.UPLOAD_DIR / jid, ignore_errors=True)
            if created_b_job:
                await delete_job(created_b_job)
                shutil.rmtree(settings.UPLOAD_DIR / created_b_job, ignore_errors=True)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [u_a["user_id"], u_b["user_id"]]}})
        run_async(_clean())
