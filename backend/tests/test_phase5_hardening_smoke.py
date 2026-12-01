"""
EchoTag — Phase 5 Tests:
- SSRF protection on /import-url (scheme, localhost, private/link-local IPs, DNS & redirects)
- ffprobe media validation (rejects spoofed extension, accepts genuine media regardless of MIME)
- Rate limits on /auth/login, /auth/demo, /ask, and /study-guide
- HTTP Range (206 Partial Content / 416) on /media/{jobId} and /audio/{jobId} alias
- Startup recovery marking stuck processing jobs as failed so Retry works
- Per-lens exports (Overview, Study, Meeting, Podcast) with auth/owner guards
- End-to-end demo account smoke test across all main tabs & lenses
"""
from __future__ import annotations

import asyncio
import io
import shutil
import socket
import struct
import uuid
import wave
from pathlib import Path
from unittest.mock import patch

from app.core.config import settings
from app.core.database import get_database
from app.core.rate_limit import reset_rate_limits
from app.core.security import create_access_token, hash_password
from app.main import app, recover_stuck_jobs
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


def _tiny_wav_bytes(duration_s: float = 0.25, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = int(duration_s * sample_rate)
        wf.writeframes(struct.pack("<" + "h" * frames, *([250 if i % 20 < 10 else -250 for i in range(frames)])))
    return buf.getvalue()


def test_ssrf_blocking_on_import_url():
    """Block localhost, private/link-local IPs, bad schemes, DNS private resolution, and unsafe redirects."""
    async def _mk():
        email = f"ssrf_{uuid.uuid4().hex[:8]}@echotag.ai"
        u = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="SSRF Tester")
        tok = create_access_token({"sub": u["user_id"], "email": email})
        return u["user_id"], {"Authorization": f"Bearer {tok}"}

    uid, headers = run_async(_mk())
    try:
        for bad_url in (
            "ftp://example.com/audio.mp3",
            "file:///etc/passwd",
            "http://127.0.0.1:8000/audio.mp3",
            "http://localhost/audio.mp3",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]:8000/audio.mp3",
        ):
            res = client.post("/api/v1/import-url", headers=headers, json={"url": bad_url})
            assert res.status_code == 400, f"Expected 400 for {bad_url}, got {res.status_code}"

        # DNS resolving a public-looking host to a private IP must fail (keep localhost DB DNS intact)
        orig_getaddrinfo = socket.getaddrinfo

        def _private_dns(host, port, *args, **kwargs):
            if host in ("localhost", "127.0.0.1", "::1"):
                return orig_getaddrinfo(host, port, *args, **kwargs)
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.42", 80))]

        with patch("app.core.storage.socket.getaddrinfo", side_effect=_private_dns):
            dns_res = client.post("/api/v1/import-url", headers=headers, json={"url": "https://private-dns.example/audio.mp3"})
            assert dns_res.status_code == 400

        # Redirect from public IP into 127.0.0.1 must fail cleanly
        def _public_dns(host, port, *args, **kwargs):
            if host in ("localhost", "127.0.0.1", "::1"):
                return orig_getaddrinfo(host, port, *args, **kwargs)
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]

        class _FakeStreamResp:
            def __init__(self):
                self.status_code = 302
                self.headers = {"location": "http://127.0.0.1:9000/secret.wav"}

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return False

        class _FakeAsyncClient:
            def __init__(self, **_kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return False

            def stream(self, _method, _url):
                return _FakeStreamResp()

        with (
            patch("app.core.storage.socket.getaddrinfo", side_effect=_public_dns),
            patch("httpx.AsyncClient", _FakeAsyncClient),
        ):
            redir_res = client.post("/api/v1/import-url", headers=headers, json={"url": "https://cdn.example/redirect.mp3"})
            assert redir_res.status_code == 400
            assert "blocked" in redir_res.json()["detail"].lower()
    finally:
        async def _clean_u():
            db = get_database()
            await db["users"].delete_one({"user_id": uid})
        run_async(_clean_u())


def test_ffprobe_upload_validation():
    """Upload validates stream via ffprobe regardless of extension/MIME (authenticated)."""
    async def _mk():
        email = f"ffp_{uuid.uuid4().hex[:8]}@echotag.ai"
        u = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="FFprobe Tester")
        tok = create_access_token({"sub": u["user_id"], "email": email})
        return u["user_id"], {"Authorization": f"Bearer {tok}"}

    uid, headers = run_async(_mk())
    created_job_id = None
    try:
        # 1. Spoofed .mp3 containing HTML/text must fail ffprobe -> 415
        bad_res = client.post(
            "/api/v1/upload",
            headers=headers,
            files={"file": ("spoofed.mp3", b"<html>not audio data</html>", "audio/mpeg")},
            data={"force": "true"},
        )
        assert bad_res.status_code == 415

        # 2. Genuine WAV uploaded with generic octet-stream MIME passes ffprobe -> 202
        wav_data = _tiny_wav_bytes()
        with patch("app.api.v1.routes._dispatch_task"):
            ok_res = client.post(
                "/api/v1/upload",
                headers=headers,
                files={"file": ("real_blob.bin", wav_data, "application/octet-stream")},
                data={"force": "true"},
            )
        assert ok_res.status_code == 202
        created_job_id = ok_res.json()["job_id"]
    finally:
        async def _clean():
            if created_job_id:
                await delete_job(created_job_id)
                shutil.rmtree(settings.UPLOAD_DIR / created_job_id, ignore_errors=True)
            db = get_database()
            await db["users"].delete_one({"user_id": uid})
        run_async(_clean())


def test_rate_limits_on_auth_ask_and_generate(monkeypatch):
    """Verify 429 rate limiting triggers cleanly on /auth/login, /auth/demo, /ask, and /study-guide."""
    reset_rate_limits()
    monkeypatch.setattr(settings, "AUTH_RATE_LIMIT_PER_MIN", 2)
    monkeypatch.setattr(settings, "ASK_RATE_LIMIT_PER_MIN", 2)
    monkeypatch.setattr(settings, "LENS_RATE_LIMIT_PER_MIN", 2)

    async def _setup():
        user = await create_user(
            email=f"rl_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Rate User",
        )
        jid = await create_job("rl.wav", "orig.wav", user_id=user["user_id"], title="Rate Job")
        await update_job_transcript(jid, [{"start": 0.0, "end": 5.0, "speaker": "Host", "text": "Latency testing notes."}])
        await update_job_results(jid, [{"chapter_id": "ch-0", "start": 0.0, "end": 5.0, "title": "Intro", "summary": "Summary.", "sentence_indices": [0]}], [], [])
        await update_job_status(jid, "done")
        return user, jid

    user, job_id = run_async(_setup())
    tok = create_access_token({"sub": user["user_id"], "email": user["email"]})
    headers = {"Authorization": f"Bearer {tok}"}

    try:
        # /auth/login limit=2
        for _ in range(2):
            assert client.post("/api/v1/auth/login", json={"email": user["email"], "password": "wrong"}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"email": user["email"], "password": "wrong"}).status_code == 429

        # /auth/demo limit=2
        for _ in range(2):
            assert client.post("/api/v1/auth/demo").status_code == 200
        assert client.post("/api/v1/auth/demo").status_code == 429

        # /ask limit=2
        for _ in range(2):
            assert client.post(f"/api/v1/jobs/{job_id}/ask", headers=headers, json={"question": "What happened?"}).status_code == 200
        assert client.post(f"/api/v1/jobs/{job_id}/ask", headers=headers, json={"question": "What happened?"}).status_code == 429

        # /study-guide limit=2
        for _ in range(2):
            assert client.post(f"/api/v1/jobs/{job_id}/study-guide", headers=headers).status_code == 200
        assert client.post(f"/api/v1/jobs/{job_id}/study-guide", headers=headers).status_code == 429
    finally:
        reset_rate_limits()
        async def _clean():
            await delete_job(job_id)
            db = get_database()
            await db["users"].delete_one({"user_id": user["user_id"]})
        run_async(_clean())


def test_media_range_206_startup_recovery_and_lens_exports():
    """Test /media/{id} 206 Range serving, /audio/{id} alias, startup job recovery, and per-lens exports."""
    reset_rate_limits()
    wav_bytes = _tiny_wav_bytes(duration_s=0.5)

    async def _setup():
        owner = await create_user(
            email=f"p5_owner_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="P5 Owner",
        )
        other = await create_user(
            email=f"p5_other_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="P5 Other",
        )
        jid = await create_job("p5_session.wav", "original.wav", user_id=owner["user_id"], title="Sprint Sync & Decisions")
        media_path = settings.UPLOAD_DIR / jid / "original.wav"
        media_path.parent.mkdir(parents=True, exist_ok=True)
        media_path.write_bytes(wav_bytes)

        await update_job_transcript(jid, [
            {"start": 0.0, "end": 4.0, "speaker": "Alice", "text": "We decided to deploy range streaming today."},
            {"start": 4.0, "end": 8.0, "speaker": "Bob", "text": "Bob will update the nginx config by Friday."},
        ])
        await update_job_results(
            jid,
            [{"chapter_id": "ch-0", "start": 0.0, "end": 8.0, "title": "Streaming Rollout", "summary": "Range rollout plan.", "sentence_indices": [0, 1]}],
            [],
            [],
        )
        await update_job_status(jid, "done")
        share_tok = await create_share_token(jid)

        stuck_jid = await create_job("stuck.wav", "orig.wav", user_id=owner["user_id"])
        await update_job_status(stuck_jid, "processing")
        return owner, other, jid, stuck_jid, share_tok

    owner, other, job_id, stuck_job_id, share_tok = run_async(_setup())
    owner_hdr = {"Authorization": f"Bearer {create_access_token({'sub': owner['user_id'], 'email': owner['email']})}"}
    other_hdr = {"Authorization": f"Bearer {create_access_token({'sub': other['user_id'], 'email': other['email']})}"}

    try:
        # 1. HTTP Range 200 / 206 / 416 on /media/{job_id} and /audio/{job_id}
        assert client.get(f"/api/v1/media/{job_id}").status_code == 401
        full = client.get(f"/api/v1/media/{job_id}", headers=owner_hdr)
        assert full.status_code == 200
        assert full.headers.get("accept-ranges") == "bytes"
        assert full.content == wav_bytes

        partial = client.get(f"/api/v1/media/{job_id}", headers={**owner_hdr, "Range": "bytes=0-63"})
        assert partial.status_code == 206
        assert partial.headers["content-range"] == f"bytes 0-63/{len(wav_bytes)}"
        assert partial.content == wav_bytes[:64]

        alias_partial = client.get(f"/api/v1/audio/{job_id}", headers={**owner_hdr, "Range": "bytes=-32"})
        assert alias_partial.status_code == 206
        assert alias_partial.content == wav_bytes[-32:]

        bad_range = client.get(f"/api/v1/media/{job_id}", headers={**owner_hdr, "Range": "bytes=9999999-10000000"})
        assert bad_range.status_code == 416

        # 2. Startup recovery marks stuck job as failed and Retry works
        recovered = run_async(recover_stuck_jobs())
        assert recovered >= 1
        stuck_after = run_async(get_job(stuck_job_id))
        assert stuck_after["status"] == "failed"
        assert stuck_after["failed_stage"] == "startup_recovery"

        with patch("app.api.v1.routes._dispatch_task"):
            retry_res = client.post(f"/api/v1/jobs/{stuck_job_id}/retry", headers=owner_hdr)
        assert retry_res.status_code == 200
        assert run_async(get_job(stuck_job_id))["status"] == "queued"

        # 3. Protected Meeting & Podcast lens export checks (401, 403, 404, 200)
        for path in (
            f"/api/v1/export/{job_id}/meeting/md",
            f"/api/v1/export/{job_id}/meeting/docx",
            f"/api/v1/export/{job_id}/podcast/md",
            f"/api/v1/export/{job_id}/podcast/chapters",
        ):
            assert client.get(path).status_code == 401
            assert client.get(path, headers=other_hdr).status_code == 403
            ok = client.get(path, headers=owner_hdr)
            assert ok.status_code == 200
            share_ok = client.get(path, params={"share_token": share_tok})
            assert share_ok.status_code == 200

        assert client.get(f"/api/v1/export/missing-{uuid.uuid4().hex[:6]}/meeting/md", headers=owner_hdr).status_code == 404
        ch_list_text = client.get(f"/api/v1/export/{job_id}/podcast/chapters", headers=owner_hdr).text
        assert "00:00 " in ch_list_text
        md_minutes = client.get(f"/api/v1/export/{job_id}/meeting/md", headers=owner_hdr).text
        assert "Meeting Minutes:" in md_minutes and "Action Items" in md_minutes
    finally:
        async def _clean():
            await delete_job(job_id)
            await delete_job(stuck_job_id)
            shutil.rmtree(settings.UPLOAD_DIR / job_id, ignore_errors=True)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [owner["user_id"], other["user_id"]]}})
        run_async(_clean())


def test_e2e_demo_smoke_tabs_and_lenses():
    """
    End-to-end API smoke test: signs in with Demo Account, opens seeded recording,
    verifies Overview/Chapters/Transcript/Ask/Analytics/Export data and all 4 lenses.
    """
    reset_rate_limits()
    auth_res = client.post("/api/v1/auth/demo")
    assert auth_res.status_code == 200
    tok = auth_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {tok}"}

    jobs_res = client.get("/api/v1/jobs", headers=headers)
    assert jobs_res.status_code == 200
    done_jobs = [j for j in jobs_res.json()["jobs"] if j["status"] == "done"]
    assert len(done_jobs) >= 1
    job_id = done_jobs[0]["job_id"]

    # Results payload powers Overview, Chapters, Transcript, and Analytics tabs
    res_data = client.get(f"/api/v1/results/{job_id}", headers=headers).json()
    assert len(res_data["chapters"]) >= 1
    assert len(res_data["transcript"]) >= 1
    assert res_data["duration"] > 0

    # Ask tab
    ask_res = client.post(f"/api/v1/jobs/{job_id}/ask", headers=headers, json={"question": "What are the main takeaways?"})
    assert ask_res.status_code == 200
    assert ask_res.json()["answer"]

    # Media playback works with Range
    media_res = client.get(f"/api/v1/media/{job_id}", headers={**headers, "Range": "bytes=0-15"})
    assert media_res.status_code in (200, 206)

    # All 4 lenses generate and retrieve cleanly
    for lens in ("overview", "study", "meeting", "podcast"):
        gen = client.post(f"/api/v1/jobs/{job_id}/lens/{lens}/generate", headers=headers)
        assert gen.status_code == 200, f"Lens {lens} failed: {gen.text}"
        fetched = client.get(f"/api/v1/jobs/{job_id}/lens/{lens}", headers=headers)
        assert fetched.status_code == 200
        assert isinstance(fetched.json()["items"], dict)

    # Export formats across lenses respond 200
    for exp_path in ("html", "md", "srt", "vtt", "txt", "json", "docx", "pptx", "meeting/md", "meeting/docx", "podcast/md", "podcast/chapters"):
        exp_res = client.get(f"/api/v1/export/{job_id}/{exp_path}", headers=headers)
        assert exp_res.status_code == 200, f"Export {exp_path} failed: {exp_res.status_code}"

    # Verify built SPA entry exists
    dist_index = Path(__file__).resolve().parents[2] / "frontend" / "dist" / "index.html"
    if dist_index.exists():
        html = dist_index.read_text(encoding="utf-8")
        assert '<div id="root"></div>' in html
