"""
EchoTag — Phase 8 Tests:
- Optional pyannote.audio diarization gated behind ENABLE_PYANNOTE & HF_TOKEN with Speaker turns fallback
- Speaker persistence & Ask retrieval filtering by speaker (explicit param + "what did <speaker> say")
- Sentiment/emotion timeline scoring per sentence, per speaker, and per 60s window
"""
from __future__ import annotations

import asyncio
import sys
import types
import uuid
from pathlib import Path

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
from fastapi.testclient import TestClient
from pipeline.sentiment import analyze_sentiment_timeline
from pipeline.speaker_tagger import diarize_speakers

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_pyannote_gate_fallback_and_mocked_neural(tmp_path: Path, monkeypatch):
    """Verify ENABLE_PYANNOTE / HF_TOKEN gating, clear fallback notices, and mocked pyannote mapping."""
    sentences = [
        {"start": 0.0, "end": 4.0, "text": "Hello team."},
        {"start": 6.0, "end": 10.0, "text": "Thanks for joining."},
    ]
    wav = tmp_path / "audio.wav"
    wav.write_bytes(b"RIFF")

    # 1. Disabled by flag -> Speaker turns fallback with clear notice
    monkeypatch.setattr(settings, "ENABLE_PYANNOTE", False)
    monkeypatch.setattr(settings, "HF_TOKEN", "")
    tagged1, meta1 = diarize_speakers(sentences, audio_path=wav, use_pyannote=True)
    assert meta1["mode"] == "speaker_turns"
    assert meta1["label"] == "Speaker turns"
    assert "ENABLE_PYANNOTE" in meta1["notice"]
    assert tagged1[0]["speaker"] == "Speaker 1"

    # 2. Enabled flag but missing HF_TOKEN -> fallback with clear notice
    monkeypatch.setattr(settings, "ENABLE_PYANNOTE", True)
    monkeypatch.setattr(settings, "HF_TOKEN", "")
    _, meta2 = diarize_speakers(sentences, audio_path=wav, use_pyannote=True)
    assert meta2["mode"] == "speaker_turns"
    assert "HF_TOKEN" in meta2["notice"]

    # 3. Enabled + HF_TOKEN + missing pyannote package -> graceful fallback without crash
    monkeypatch.setattr(settings, "HF_TOKEN", "hf_dummy_token")
    _, meta3 = diarize_speakers(sentences, audio_path=wav, use_pyannote=True)
    assert meta3["mode"] == "speaker_turns"
    assert "Speaker turns" in meta3["notice"]

    # 4. Enabled + HF_TOKEN + mocked pyannote Pipeline -> neural diarization mode
    class _Turn:
        def __init__(self, start: float, end: float):
            self.start = start
            self.end = end

    class _FakeAnnotation:
        def itertracks(self, yield_label: bool = True):
            yield (_Turn(0.0, 4.5), "A", "SPEAKER_00")
            yield (_Turn(5.5, 10.5), "B", "SPEAKER_01")

    class _FakePipeline:
        @classmethod
        def from_pretrained(cls, _name: str, use_auth_token: str | None = None):
            assert use_auth_token == "hf_dummy_token"
            return cls()

        def __call__(self, _path: str):
            return _FakeAnnotation()

    fake_mod = types.ModuleType("pyannote")
    fake_audio_mod = types.ModuleType("pyannote.audio")
    fake_audio_mod.Pipeline = _FakePipeline
    monkeypatch.setitem(sys.modules, "pyannote", fake_mod)
    monkeypatch.setitem(sys.modules, "pyannote.audio", fake_audio_mod)

    tagged4, meta4 = diarize_speakers(sentences, audio_path=wav, use_pyannote=True)
    assert meta4["mode"] == "neural_diarization"
    assert meta4["notice"] is None
    assert tagged4[0]["speaker"] == "Speaker 1"
    assert tagged4[1]["speaker"] == "Speaker 2"


def test_speaker_ask_filtering_rename_and_sentiment_timeline():
    """Verify Ask speaker filter (explicit + natural query), speaker rename, and 60s sentiment timeline."""

    async def _setup():
        email = f"p8_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="Phase 8 User")
        tok = create_access_token({"sub": user["user_id"], "email": email})
        jid = await create_job("speakers_p8.wav", "orig.wav", user_id=user["user_id"], title="Architecture & Sentiment Sync")
        transcript = [
            {
                "start": 2.0,
                "end": 12.0,
                "speaker": "Elena Vance",
                "text": "INT8 Faster-Whisper quantization works great and delivered huge latency gains.",
            },
            {
                "start": 65.0,
                "end": 78.0,
                "speaker": "Marcus Chen",
                "text": "Database sharding overhead caused slow failures and critical errors during peak load.",
            },
        ]
        chapters = [
            {
                "chapter_id": "ch-0",
                "start": 0.0,
                "end": 50.0,
                "title": "Quantization Wins",
                "summary": "INT8 gains.",
                "sentence_indices": [0],
            },
            {
                "chapter_id": "ch-1",
                "start": 50.0,
                "end": 100.0,
                "title": "Database Sharding Errors",
                "summary": "Sharding failures.",
                "sentence_indices": [1],
            },
        ]
        sent_tl = analyze_sentiment_timeline(transcript, duration=100.0, window_s=60.0)
        await update_job_transcript(jid, transcript)
        await update_job_results(jid, chapters, [], [], sentiment_timeline=sent_tl)
        await update_job_status(jid, "done")
        return user["user_id"], {"Authorization": f"Bearer {tok}"}, jid

    uid, headers, job_id = run_async(_setup())

    try:
        # 1. Verify sentiment timeline structure: positive win 0 vs negative win 1 & per-speaker scores
        res = client.get(f"/api/v1/results/{job_id}", headers=headers)
        assert res.status_code == 200
        tl = res.json()["sentiment_timeline"]
        assert len(tl["windows"] if "windows" in tl else tl["timeline"]) == 2
        assert tl["timeline"][0]["label"] == "positive"
        assert tl["timeline"][0]["avg_score"] > 0
        assert tl["timeline"][1]["label"] == "negative"
        assert tl["timeline"][1]["avg_score"] < 0
        by_spk = {p["speaker"]: p for p in tl["per_speaker"]}
        assert by_spk["Elena Vance"]["label"] == "positive"
        assert by_spk["Marcus Chen"]["label"] == "negative"

        # 2. Explicit speaker filter in Ask limits retrieval strictly to Elena Vance
        ask_explicit = client.post(
            f"/api/v1/jobs/{job_id}/ask",
            headers=headers,
            json={"question": "What happened with sharding or latency?", "speaker": "Elena Vance"},
        )
        assert ask_explicit.status_code == 200
        exp_data = ask_explicit.json()
        assert exp_data["speaker_filter"] == "Elena Vance"
        assert all(c["speaker"] == "Elena Vance" for c in exp_data["citations"])

        # 3. Natural language query "what did Marcus say about..." filters to Marcus Chen
        ask_natural = client.post(
            f"/api/v1/jobs/{job_id}/ask",
            headers=headers,
            json={"question": "What did Marcus say about sharding errors?"},
        )
        assert ask_natural.status_code == 200
        nat_data = ask_natural.json()
        assert nat_data["speaker_filter"] == "Marcus Chen"
        assert len(nat_data["citations"]) >= 1
        assert all(c["speaker"] == "Marcus Chen" for c in nat_data["citations"])

        # 4. Unknown speaker returns clean empty citations message
        ask_none = client.post(
            f"/api/v1/jobs/{job_id}/ask",
            headers=headers,
            json={"question": "What happened?", "speaker": f"Ghost_{uuid.uuid4().hex[:4]}"},
        )
        assert ask_none.status_code == 200
        assert ask_none.json()["citations"] == []

        # 5. Speaker rename persists across transcript, speakers, and refreshes sentiment_timeline
        ren = client.put(
            f"/api/v1/jobs/{job_id}/speakers",
            headers=headers,
            json={"old_speaker": "Marcus Chen", "new_speaker": "Dr. Marcus"},
        )
        assert ren.status_code == 200
        stored = run_async(get_job(job_id))
        assert "Dr. Marcus" in stored["speakers"]
        assert any(p["speaker"] == "Dr. Marcus" for p in stored["sentiment_timeline"]["per_speaker"])
    finally:
        async def _clean():
            await delete_job(job_id)
            db = get_database()
            await db["users"].delete_one({"user_id": uid})
            db = get_database()
            await db["jobs"].delete_one({"job_id": job_id})
        run_async(_clean())
