"""
EchoTag — Phase 10 Tests: Live WebSocket Capture Streaming, Concurrency/Duration Caps & PWA Assets.
"""
from __future__ import annotations

import asyncio
import json
import math
import shutil
import struct
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.database import get_database
from app.core.rate_limit import reset_rate_limits
from app.main import app
from app.models.job import delete_job, get_job
from fastapi.testclient import TestClient
from pipeline.live_capture import (
    acquire_live_session,
    compute_pcm_rms,
    get_live_session_count,
    is_speech_chunk,
    release_live_session,
    write_pcm_to_wav,
)
from starlette.websockets import WebSocketDisconnect

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _create_user_token(email: str, name: str) -> tuple[str, str]:
    resp = client.post("/api/v1/auth/signup", json={"email": email, "password": "Password123!", "name": name})
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["user"]["user_id"], data["access_token"]


def _make_sine_pcm(duration_s: float = 0.5, sample_rate: int = 16000, amp: int = 12000) -> bytes:
    total_samples = int(duration_s * sample_rate)
    samples = [
        int(amp * math.sin(2.0 * math.pi * 440.0 * (i / sample_rate)))
        for i in range(total_samples)
    ]
    return struct.pack(f"<{total_samples}h", *samples)


def _cleanup(user_id: str, job_ids: list[str]) -> None:
    async def _clean():
        db = get_database()
        await db["users"].delete_one({"user_id": user_id})
        await db["api_keys"].delete_many({"user_id": user_id})
        for jid in job_ids:
            await delete_job(jid)
            shutil.rmtree(settings.UPLOAD_DIR / jid, ignore_errors=True)

    run_async(_clean())


def test_live_vad_wav_writer_and_session_caps(tmp_path: Path, monkeypatch):
    """Test RMS VAD helpers, WAV serialization, and concurrent session limit enforcement."""
    silent = b"\x00\x00" * 1600
    loud = _make_sine_pcm(duration_s=0.1, amp=12000)
    assert compute_pcm_rms(silent) == 0.0
    assert is_speech_chunk(silent) is False
    assert is_speech_chunk(loud) is True

    wav_file = write_pcm_to_wav(loud, tmp_path / "cap.wav", sample_rate=16000)
    assert wav_file.exists() and wav_file.stat().st_size > 44

    uid = f"ws-cap-{uuid.uuid4().hex[:6]}"
    monkeypatch.setattr(settings, "LIVE_MAX_CONCURRENT_SESSIONS", 1)
    ok1, cnt1 = acquire_live_session(uid)
    assert ok1 is True and cnt1 == 1
    ok2, cnt2 = acquire_live_session(uid)
    assert ok2 is False and cnt2 == 1
    release_live_session(uid)
    assert get_live_session_count(uid) == 0


def test_websocket_live_auth_stream_partials_save_and_duration_limit(monkeypatch):
    """Test /ws/live auth, partial/final events, job queuing on stop, and duration cap."""
    reset_rate_limits()
    uid, token = _create_user_token(f"p10-live-{uuid.uuid4().hex[:6]}@example.com", "Live User")
    created_jobs: list[str] = []

    try:
        # 1. Missing auth rejected with 4401
        raised = False
        try:
            with client.websocket_connect("/ws/live") as _ws:
                pass
        except WebSocketDisconnect as exc:
            raised = True
            assert exc.code == 4401
        assert raised

        # Main JWT in ?token= URL param must also be rejected (4401)
        for ws_ep in ("/ws/live", "/api/v1/ws/live"):
            jwt_rejected = False
            try:
                with client.websocket_connect(f"{ws_ep}?token={token}") as _ws:
                    pass
            except WebSocketDisconnect as exc:
                jwt_rejected = True
                assert exc.code == 4401
            assert jwt_rejected

        # 2. Authenticated WebSocket (via single-use ws_live stream_token) streams PCM chunks -> emits partials -> stops & queues job
        dispatched: list[str] = []
        monkeypatch.setattr("app.api.v1.routes._dispatch_task", lambda jid: dispatched.append(jid))
        monkeypatch.setattr(settings, "LIVE_CHUNK_STEP_S", 0.5)
        monkeypatch.setattr(settings, "LIVE_MAX_DURATION_S", 30)
        monkeypatch.setattr("app.api.v1.routes.transcribe_pcm_window", lambda _pcm, _sr=16000: "hello live capture")

        ws_st1 = client.post(
            "/api/v1/auth/stream-token",
            headers={"Authorization": f"Bearer {token}"},
            json={"scope": "ws_live"},
        ).json()["stream_token"]

        with client.websocket_connect(f"/api/v1/ws/live?stream_token={ws_st1}") as ws:
            ready = ws.receive_json()
            assert ready["type"] == "ready"
            assert ready["sample_rate"] == 16000

            ws.send_text(json.dumps({"type": "config", "output_lens": "meeting", "title": "Standup Live"}))
            cfg = ws.receive_json()
            assert cfg["type"] == "configured"
            assert cfg["output_lens"] == "meeting"

            # Send 0.6s speech PCM chunk to trigger partial/final transcription
            ws.send_bytes(_make_sine_pcm(duration_s=0.6))
            msg1 = ws.receive_json()
            assert msg1["type"] in ("partial", "final")
            assert msg1["text"] == "hello live capture"

            ws.send_text(json.dumps({"type": "stop", "save": True}))
            events = []
            while True:
                ev = ws.receive_json()
                events.append(ev)
                if ev.get("type") in ("saved", "stopped"):
                    break

            saved_ev = events[-1]
            assert saved_ev["type"] == "saved"
            jid = saved_ev["job_id"]
            created_jobs.append(jid)
            assert jid in dispatched

            stored = run_async(get_job(jid))
            assert stored is not None
            assert stored["user_id"] == uid
            assert stored["lens"] == "meeting"
            assert stored["options"]["live_capture"] is True
            assert (settings.UPLOAD_DIR / jid / "original.wav").exists()

        # Session count released after disconnect
        assert get_live_session_count(uid) == 0

        # 3. Duration cap triggers limit_reached and auto-save
        monkeypatch.setattr(settings, "LIVE_MAX_DURATION_S", 1)
        monkeypatch.setattr(settings, "LIVE_CHUNK_STEP_S", 10.0)
        ws_st2 = client.post(
            "/api/v1/auth/stream-token",
            headers={"Authorization": f"Bearer {token}"},
            json={"scope": "ws_live"},
        ).json()["stream_token"]
        with client.websocket_connect(f"/ws/live?stream_token={ws_st2}") as ws2:
            assert ws2.receive_json()["type"] == "ready"
            ws2.send_bytes(_make_sine_pcm(duration_s=1.2))
            ev_limit = ws2.receive_json()
            assert ev_limit["type"] == "limit_reached"
            ev_saved = ws2.receive_json()
            assert ev_saved["type"] == "saved"
            created_jobs.append(ev_saved["job_id"])

        assert get_live_session_count(uid) == 0
    finally:
        _cleanup(uid, created_jobs)


def test_pwa_and_worklet_assets_present():
    """Verify AudioWorklet processor, Vite PWA plugin config, and offline cache files exist."""
    root = Path(__file__).resolve().parents[2]
    worklet = root / "frontend" / "public" / "pcm-worklet.js"
    vite_cfg = root / "frontend" / "vite.config.js"
    offline_cache = root / "frontend" / "src" / "utils" / "offlineCache.ts"
    assert worklet.exists()
    assert "registerProcessor('echotag-pcm-processor'" in worklet.read_text(encoding="utf-8")
    vite_text = vite_cfg.read_text(encoding="utf-8")
    assert "VitePWA" in vite_text and "NetworkOnly" in vite_text
    assert offline_cache.exists()
