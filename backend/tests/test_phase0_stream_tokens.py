"""
Phase 0 Security & Audit Regression Tests:
- Short-lived, scoped, hashed `st_` stream tokens (`POST /api/v1/auth/stream-token`)
- Atomic single-use consumption (`ws_live`), 404 on non-owned jobs, Cache-Control: no-store, rate limit
- Rejection of main long-lived JWT in URL query params (`?token=`) on every route:
  media, audio, events, export, thumbnail, /ws/live, /api/v1/ws/live, shared-page media
- Referrer-Policy: no-referrer & uvicorn access log query-string redaction
"""
from __future__ import annotations

import hashlib
import io
import logging
import os
import uuid
import wave
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from pymongo import MongoClient
from starlette.websockets import WebSocketDisconnect

os.environ.setdefault("MONGO_URI", "mongodb://localhost:27017")
os.environ.setdefault("MONGO_DB_NAME", "echotag")

from app.core.config import settings
from app.core.rate_limit import _buckets
from app.main import app


def _make_wav_bytes(duration_s: float = 1.0, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * int(duration_s * sample_rate))
    return buf.getvalue()


def _signup(client: TestClient, tag: str) -> tuple[str, dict]:
    email = f"p0_{tag}_{uuid.uuid4().hex[:6]}@echotag.test"
    res = client.post(
        "/api/v1/auth/signup",
        json={"name": f"User {tag}", "email": email, "password": "StrongTestPassword123!"},
    )
    assert res.status_code == 201, res.text
    data = res.json()
    return data["access_token"], data["user"]


def test_stream_token_lifecycle_and_url_jwt_rejection(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    _buckets.clear()

    with TestClient(app) as client:
        tok_a, user_a = _signup(client, "owner")
        tok_b, _user_b = _signup(client, "other")
        hdr_a = {"Authorization": f"Bearer {tok_a}"}
        hdr_b = {"Authorization": f"Bearer {tok_b}"}

        # Seed a completed job owned by User A with real WAV + thumbnail + share_token
        wav_bytes = _make_wav_bytes(1.2)
        with patch("app.api.v1.routes._dispatch_task"):
            up = client.post(
                "/api/v1/upload",
                headers=hdr_a,
                files={"file": ("phase0_test.wav", wav_bytes, "audio/wav")},
            )
        assert up.status_code in (200, 202), up.text
        jid = up.json()["job_id"]
        job_dir = tmp_path / jid
        thumb_path = job_dir / "thumb_ch-0.png"
        # Minimal valid 1x1 PNG header bytes
        thumb_path.write_bytes(
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
            b"\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
        )

        # Mark job done in Mongo sync via PyMongo (avoids altering Motor event loops)
        mongo_cli = MongoClient(settings.MONGO_URI)
        sync_db = mongo_cli[settings.MONGO_DB_NAME]
        share_tok = f"share_{uuid.uuid4().hex[:10]}"
        sync_db["jobs"].update_one(
            {"job_id": jid},
            {
                "$set": {
                    "status": "done",
                    "duration": 1.2,
                    "share_token": share_tok,
                    "transcript": [{"start": 0.0, "end": 1.0, "text": "Hello stream token.", "speaker": "Speaker 1"}],
                    "chapters": [
                        {
                            "chapter_id": "ch-0",
                            "start": 0.0,
                            "end": 1.2,
                            "title": "Intro",
                            "summary": "Hello stream token.",
                            "thumbnail_path": "thumb_ch-0.png",
                        }
                    ],
                }
            },
        )

        # 1. Mint endpoint auth, ownership (404 on non-owned!), validation & headers
        assert client.post("/api/v1/auth/stream-token", json={"scope": "media", "job_id": jid}).status_code == 401
        assert client.post("/api/v1/auth/stream-token", headers=hdr_b, json={"scope": "media", "job_id": jid}).status_code == 404
        assert client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": "missing-id"}).status_code == 404
        assert client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": jid, "extra_field": 1}).status_code == 422

        mint_media = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": jid})
        assert mint_media.status_code == 200, mint_media.text
        assert "no-store" in mint_media.headers.get("cache-control", "").lower()
        assert mint_media.headers.get("referrer-policy") == "no-referrer"
        m_body = mint_media.json()
        media_st = m_body["stream_token"]
        assert media_st.startswith("st_")
        assert m_body["single_use"] is False
        assert m_body["scope"] == "media"
        assert m_body["job_id"] == jid

        # Check token is stored SHA-256 hashed in MongoDB + TTL index exists
        expected_hash = hashlib.sha256(media_st.encode("utf-8")).hexdigest()
        stored_tok = sync_db["stream_tokens"].find_one({"token_hash": expected_hash}, {"_id": 0})
        raw_tok_doc = sync_db["stream_tokens"].find_one({"token": media_st})
        idxs = sync_db["stream_tokens"].index_information()
        assert stored_tok is not None and stored_tok["user_id"] == user_a["user_id"]
        assert raw_tok_doc is None
        assert any(
            idx.get("expireAfterSeconds") == 0 and any(k[0] == "expires_at" for k in idx.get("key", []))
            for idx in idxs.values()
        ), f"Missing Mongo TTL index on expires_at: {idxs}"

        # 2. Main JWT in URL `?token=` MUST be rejected on EVERY route (8 routes)
        for method, path in [
            ("GET", f"/api/v1/media/{jid}"),
            ("GET", f"/api/v1/audio/{jid}"),
            ("GET", f"/api/v1/jobs/{jid}/events"),
            ("GET", f"/api/v1/export/{jid}/srt"),
            ("GET", f"/api/v1/jobs/{jid}/chapters/ch-0/thumbnail"),
            ("GET", f"/api/v1/shared/{share_tok}/audio"),
        ]:
            resp = client.request(method, path, params={"token": tok_a})
            assert resp.status_code == 401, f"{path}?token=<jwt> returned {resp.status_code}, expected 401"

        for ws_path in ("/ws/live", "/api/v1/ws/live"):
            try:
                with client.websocket_connect(f"{ws_path}?token={tok_a}") as _ws:
                    raise AssertionError(f"{ws_path}?token=<jwt> should have been rejected")
            except WebSocketDisconnect as exc:
                assert exc.code == 4401

        # 3. Valid `stream_token` works for media/audio (including multi-Range 206) and sets no-referrer
        r_m1 = client.get(f"/api/v1/media/{jid}", params={"stream_token": media_st}, headers={"Range": "bytes=0-127"})
        r_m2 = client.get(f"/api/v1/audio/{jid}", params={"stream_token": media_st}, headers={"Range": "bytes=128-255"})
        assert r_m1.status_code in (200, 206)
        assert r_m2.status_code in (200, 206)
        assert r_m1.headers.get("referrer-policy") == "no-referrer"

        # Scoped to job_id and scope: media token fails on other routes and other jobs
        assert client.get("/api/v1/media/other-job-id", params={"stream_token": media_st}).status_code in (401, 404)
        assert client.get(f"/api/v1/jobs/{jid}/events", params={"stream_token": media_st}).status_code == 401
        assert client.get(f"/api/v1/export/{jid}/srt", params={"stream_token": media_st}).status_code == 401
        assert client.get(f"/api/v1/jobs/{jid}/chapters/ch-0/thumbnail", params={"stream_token": media_st}).status_code == 401

        # Shared link media still works cleanly with share_token and sets no-referrer
        r_shared = client.get(f"/api/v1/shared/{share_tok}/audio", headers={"Range": "bytes=0-63"})
        assert r_shared.status_code in (200, 206)
        assert r_shared.headers.get("referrer-policy") == "no-referrer"

        # 4. Expired media token is rejected cleanly (401)
        h_media = hashlib.sha256(media_st.encode("utf-8")).hexdigest()
        sync_db["stream_tokens"].update_one(
            {"token_hash": h_media},
            {"$set": {"expires_at": datetime.now(UTC) - timedelta(seconds=10)}},
        )
        mongo_cli.close()
        assert client.get(f"/api/v1/media/{jid}", params={"stream_token": media_st}).status_code == 401

        # 5. `ws_live` stream_token is strictly single-use via atomic consumption
        mint_ws = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "ws_live"})
        assert mint_ws.status_code == 200, mint_ws.text
        ws_data = mint_ws.json()
        ws_st = ws_data["stream_token"]
        assert ws_st.startswith("st_") and ws_data["single_use"] is True

        with client.websocket_connect(f"/api/v1/ws/live?stream_token={ws_st}") as ws:
            ready = ws.receive_json()
            assert ready["type"] == "ready"
            ws.send_json({"type": "stop", "save": False})

        # Replaying the exact same single-use `ws_live` token MUST fail with 4401
        try:
            with client.websocket_connect(f"/ws/live?stream_token={ws_st}") as _ws_replay:
                raise AssertionError("Replayed single-use ws_live stream_token should have failed")
        except WebSocketDisconnect as exc:
            assert exc.code == 4401

        # 6. Rate limiting on stream-token mint endpoint returns 429 + Retry-After
        monkeypatch.setattr(settings, "STREAM_TOKEN_RATE_LIMIT_PER_MIN", 2)
        _buckets.clear()
        assert client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "ws_live"}).status_code == 200
        assert client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "ws_live"}).status_code == 200
        r_rl = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "ws_live"})
        assert r_rl.status_code == 429
        assert "retry-after" in {k.lower() for k in r_rl.headers}


def test_long_playback_past_ttl_re_mint_and_seek(tmp_path: Path, monkeypatch):
    """Simulate playback past a short media token TTL followed by re-mint and byte-range seek."""
    import time

    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "STREAM_MEDIA_TOKEN_TTL_SECONDS", 2)
    monkeypatch.setattr(settings, "STREAM_TOKEN_RATE_LIMIT_PER_MIN", 60)
    _buckets.clear()

    with TestClient(app) as client:
        tok_a, _ = _signup(client, "ttlplay")
        hdr_a = {"Authorization": f"Bearer {tok_a}"}
        wav_bytes = _make_wav_bytes(3.0)
        with patch("app.api.v1.routes._dispatch_task"):
            up = client.post(
                "/api/v1/upload",
                headers=hdr_a,
                files={"file": ("long_ttl.wav", wav_bytes, "audio/wav")},
            )
        assert up.status_code in (200, 202)
        jid = up.json()["job_id"]

        r1 = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": jid})
        assert r1.status_code == 200
        st1 = r1.json()["stream_token"]
        assert client.get(f"/api/v1/media/{jid}", params={"stream_token": st1}, headers={"Range": "bytes=0-1023"}).status_code == 206

        # Play past the 2s TTL
        time.sleep(2.3)
        assert client.get(f"/api/v1/media/{jid}", params={"stream_token": st1}, headers={"Range": "bytes=4096-8191"}).status_code == 401

        # Client re-mints on error/refresh and seeks to later byte offset
        r2 = client.post("/api/v1/auth/stream-token", headers=hdr_a, json={"scope": "media", "job_id": jid})
        assert r2.status_code == 200
        st2 = r2.json()["stream_token"]
        assert st2 != st1
        seek_resp = client.get(f"/api/v1/media/{jid}", params={"stream_token": st2}, headers={"Range": "bytes=4096-8191"})
        assert seek_resp.status_code == 206
        assert seek_resp.headers.get("content-range", "").startswith("bytes 4096-8191/")


def test_uvicorn_access_log_filter_redacts_query_tokens():
    from app.core.logging_config import QueryStringRedactionFilter

    flt = QueryStringRedactionFilter()
    rec = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname="",
        lineno=0,
        msg='%s - "%s %s HTTP/%s" %d',
        args=("127.0.0.1:5000", "GET", "/api/v1/media/abc?stream_token=st_secret123&token=eyJabc&share_token=shr99", "1.1", 206),
        exc_info=None,
    )
    assert flt.filter(rec) is True
    formatted = rec.getMessage()
    assert "st_secret123" not in formatted
    assert "eyJabc" not in formatted
    assert "shr99" not in formatted
    assert "[REDACTED]" in formatted
