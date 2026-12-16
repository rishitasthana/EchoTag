"""
EchoTag — Phase 6 Tests:
- Per-chapter entity extraction (regex fallback + optional gated spaCy fallback), GET /entities, GET /entities/{type}/{value}
- Related chapters cosine similarity & per-user isolation (GET /jobs/{id}/chapters/{cid}/related)
- Custom vocabulary CRUD (/vocabulary) & Whisper initial_prompt / hotwords truncation
- Summary length control & caching + translation (GET /jobs/{id}/summary?length=...&lang=...)
"""
from __future__ import annotations

import asyncio
import uuid
from unittest.mock import MagicMock, patch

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
from pipeline.embeddings import compute_embeddings
from pipeline.entities import extract_chapter_entities, get_spacy_status
from pipeline.transcription import build_whisper_prompt, transcribe

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_entities_extraction_optional_spacy_and_endpoints():
    """Verify entity extraction fallback, GET /entities, GET /entities/{type}/{value}, auth, 422, and user isolation."""
    # Optional spaCy disabled -> regex; missing spacy -> clean fallback without crashing
    st = get_spacy_status()
    assert st["engine"] == "regex"

    assert client.get("/api/v1/entities").status_code == 401
    assert client.get("/api/v1/entities/person/Elena%20Vance").status_code == 401

    async def _setup():
        u_a = await create_user(
            email=f"ent_a_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Entity Owner",
        )
        u_b = await create_user(
            email=f"ent_b_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Entity Other",
        )
        j_a = await create_job("london_brief.wav", "orig.wav", user_id=u_a["user_id"], title="London Briefing")
        j_b = await create_job("private_b.wav", "orig.wav", user_id=u_b["user_id"], title="Secret B")

        tr_a = [
            {
                "start": 4.0,
                "end": 12.0,
                "speaker": "Host",
                "text": "On March 15, 2026 in London, Elena Vance presented ASR results at 150ms latency for Acme Labs.",
            },
        ]
        chs_a, eng = extract_chapter_entities(
            [{
                "chapter_id": "ch-a0",
                "start": 0.0,
                "end": 15.0,
                "title": "London Keynote",
                "summary": "Elena Vance latency talk.",
                "sentence_indices": [0],
            }],
            tr_a,
        )
        assert eng == "regex"
        await update_job_transcript(j_a, tr_a)
        await update_job_results(j_a, chs_a, [], [])
        await update_job_status(j_a, "done")

        tr_b = [
            {"start": 0.0, "end": 8.0, "speaker": "B", "text": "Doctor Walter White met in Berlin on 2025-11-01."},
        ]
        chs_b, _ = extract_chapter_entities(
            [{"chapter_id": "ch-b0", "start": 0.0, "end": 8.0, "title": "Berlin", "summary": "Berlin notes.", "sentence_indices": [0]}],
            tr_b,
        )
        await update_job_transcript(j_b, tr_b)
        await update_job_results(j_b, chs_b, [], [])
        await update_job_status(j_b, "done")
        return u_a, u_b, j_a, j_b

    u_a, u_b, j_a, j_b = run_async(_setup())
    tok_a = create_access_token({"sub": u_a["user_id"], "email": u_a["email"]})
    tok_b = create_access_token({"sub": u_b["user_id"], "email": u_b["email"]})
    hdr_a = {"Authorization": f"Bearer {tok_a}"}
    hdr_b = {"Authorization": f"Bearer {tok_b}"}

    try:
        idx_res = client.get("/api/v1/entities", headers=hdr_a)
        assert idx_res.status_code == 200
        idx_data = idx_res.json()
        assert idx_data["engine"] == "regex"
        pairs = {(e["type"], e["value"]) for e in idx_data["entities"]}
        assert ("person", "Elena Vance") in pairs
        assert ("place", "London") in pairs
        assert ("date", "March 15, 2026") in pairs
        assert ("number", "150ms") in pairs
        assert ("person", "Walter White") not in pairs  # strictly isolated per user!

        assert client.get("/api/v1/entities/spaceship/Voyager", headers=hdr_a).status_code == 422

        mentions_res = client.get("/api/v1/entities/person/Elena%20Vance", headers=hdr_a)
        assert mentions_res.status_code == 200
        mentions = mentions_res.json()["mentions"]
        assert len(mentions) == 1
        assert mentions[0]["job_id"] == j_a
        assert mentions[0]["chapter_id"] == "ch-a0"
        assert mentions[0]["timestamp"] == 4.0

        # User B gets 0 mentions for User A's entity
        b_res = client.get("/api/v1/entities/person/Elena%20Vance", headers=hdr_b)
        assert b_res.status_code == 200
        assert b_res.json()["mentions"] == []
    finally:
        async def _clean():
            await delete_job(j_a)
            await delete_job(j_b)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [u_a["user_id"], u_b["user_id"]]}})
        run_async(_clean())


def test_related_chapters_similarity_and_isolation():
    """Verify stored embeddings power GET /jobs/{id}/chapters/{cid}/related with strict user isolation."""

    async def _setup():
        u_a = await create_user(email=f"rel_a_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Rel A")
        u_b = await create_user(email=f"rel_b_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Rel B")

        j1 = await create_job("asr_one.wav", "orig.wav", user_id=u_a["user_id"], title="Whisper Quantization Talk")
        j2 = await create_job("asr_two.wav", "orig.wav", user_id=u_a["user_id"], title="Edge ASR Latency & Garden")
        jb = await create_job("asr_other_user.wav", "orig.wav", user_id=u_b["user_id"], title="Other Tenant ASR")

        s1, c1 = compute_embeddings(
            [{"start": 0.0, "end": 10.0, "speaker": "Host", "text": "Quantizing Faster Whisper models to INT8 speeds up speech recognition."}],
            [{"chapter_id": "ch-asr1", "start": 0.0, "end": 10.0, "title": "Faster Whisper INT8 Quantization", "summary": "Low latency quantized ASR optimization.", "sentence_indices": [0]}],
        )
        s2, c2 = compute_embeddings(
            [
                {"start": 0.0, "end": 10.0, "speaker": "Host", "text": "Faster Whisper INT8 caching shrinks voice AI transcription latency."},
                {"start": 10.0, "end": 20.0, "speaker": "Host", "text": "Planting tomatoes and watering rose bushes in a sunny spring garden."},
            ],
            [
                {"chapter_id": "ch-asr2", "start": 0.0, "end": 10.0, "title": "Low-Latency Whisper ASR Caching", "summary": "Quantized INT8 voice pipeline optimization.", "sentence_indices": [0]},
                {"chapter_id": "ch-garden", "start": 10.0, "end": 20.0, "title": "Backyard Tomato Gardening", "summary": "Soil tips for growing heirloom tomatoes.", "sentence_indices": [1]},
            ],
        )
        sb, cb = compute_embeddings(
            [{"start": 0.0, "end": 10.0, "speaker": "Host", "text": "Faster Whisper INT8 quantization latency study."}],
            [{"chapter_id": "ch-b", "start": 0.0, "end": 10.0, "title": "Private Whisper INT8 Notes", "summary": "Quantized speech recognition notes.", "sentence_indices": [0]}],
        )
        await update_job_transcript(j1, s1)
        await update_job_results(j1, c1, [], [])
        await update_job_status(j1, "done")

        await update_job_transcript(j2, s2)
        await update_job_results(j2, c2, [], [])
        await update_job_status(j2, "done")

        await update_job_transcript(jb, sb)
        await update_job_results(jb, cb, [], [])
        await update_job_status(jb, "done")
        return u_a, u_b, j1, j2, jb

    u_a, u_b, j1, j2, jb = run_async(_setup())
    hdr_a = {"Authorization": f"Bearer {create_access_token({'sub': u_a['user_id'], 'email': u_a['email']})}"}
    hdr_b = {"Authorization": f"Bearer {create_access_token({'sub': u_b['user_id'], 'email': u_b['email']})}"}

    try:
        assert client.get(f"/api/v1/jobs/{j1}/chapters/ch-asr1/related").status_code == 401
        assert client.get(f"/api/v1/jobs/{j1}/chapters/ch-asr1/related", headers=hdr_b).status_code == 404
        assert client.get(f"/api/v1/jobs/{j1}/chapters/ch-missing/related", headers=hdr_a).status_code == 404

        rel_res = client.get(f"/api/v1/jobs/{j1}/chapters/ch-asr1/related", headers=hdr_a, params={"min_score": 0.45})
        assert rel_res.status_code == 200
        related = rel_res.json()["related"]
        assert len(related) >= 1
        assert related[0]["job_id"] == j2
        assert related[0]["chapter_id"] == "ch-asr2"
        assert related[0]["score"] >= 0.45
        assert all(item["job_id"] != j1 for item in related)
        assert all(item["job_id"] != jb for item in related)
        assert all(item["chapter_id"] != "ch-garden" for item in related)
    finally:
        async def _clean():
            await delete_job(j1)
            await delete_job(j2)
            await delete_job(jb)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [u_a["user_id"], u_b["user_id"]]}})
        run_async(_clean())


def test_vocabulary_crud_and_whisper_prompt_truncation():
    """Verify per-user /vocabulary CRUD (401/404/422) and bounded initial_prompt/hotwords injection."""
    assert client.get("/api/v1/vocabulary").status_code == 401
    assert client.post("/api/v1/vocabulary", json={"term": "TextTiling"}).status_code == 401

    async def _setup():
        u1 = await create_user(email=f"v1_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="V1")
        u2 = await create_user(email=f"v2_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="V2")
        return u1, u2

    u1, u2 = run_async(_setup())
    hdr1 = {"Authorization": f"Bearer {create_access_token({'sub': u1['user_id'], 'email': u1['email']})}"}
    hdr2 = {"Authorization": f"Bearer {create_access_token({'sub': u2['user_id'], 'email': u2['email']})}"}

    try:
        assert client.post("/api/v1/vocabulary", headers=hdr1, json={"term": "   "}).status_code == 422

        c1 = client.post("/api/v1/vocabulary", headers=hdr1, json={"term": "TextTiling", "category": "NLP"})
        assert c1.status_code == 201
        term_id = c1.json()["term_id"]

        list1 = client.get("/api/v1/vocabulary", headers=hdr1).json()["terms"]
        assert any(t["term"] == "TextTiling" for t in list1)
        assert client.get("/api/v1/vocabulary", headers=hdr2).json()["terms"] == []

        # User 2 cannot update or delete User 1's term
        assert client.put(f"/api/v1/vocabulary/{term_id}", headers=hdr2, json={"term": "Hack"}).status_code == 404
        assert client.delete(f"/api/v1/vocabulary/{term_id}", headers=hdr2).status_code == 404

        upd = client.put(f"/api/v1/vocabulary/{term_id}", headers=hdr1, json={"term": "Faster-Whisper", "category": "ASR"})
        assert upd.status_code == 200
        assert upd.json()["term"] == "Faster-Whisper"

        # Whisper prompt truncation stays strictly within limit
        long_terms = [f"TechnicalTerm_{i}" for i in range(50)]
        prompt_str, used = build_whisper_prompt(long_terms, max_chars=55)
        assert prompt_str is not None
        assert len(prompt_str) <= 55
        assert 1 <= len(used) < 50

        # transcribe passes initial_prompt & hotwords to WhisperModel cleanly
        class _FakeModel:
            def __init__(self):
                self.captured_kwargs = None

            def transcribe(self, _path, **kwargs):
                self.captured_kwargs = kwargs
                seg = MagicMock(start=0.0, end=2.0, text="Faster-Whisper works.", words=[])
                info = MagicMock(language="en", language_probability=0.99)
                return [seg], info

        fake_model = _FakeModel()
        with patch("pipeline.transcription.get_whisper_model", return_value=fake_model):
            res = transcribe("dummy.wav", custom_terms=["Faster-Whisper", "TextTiling"])
        assert "Faster-Whisper" in fake_model.captured_kwargs["initial_prompt"]
        assert "TextTiling" in fake_model.captured_kwargs["hotwords"]
        assert res.vocabulary_used == ["Faster-Whisper", "TextTiling"]

        del_res = client.delete(f"/api/v1/vocabulary/{term_id}", headers=hdr1)
        assert del_res.status_code == 200
    finally:
        async def _clean():
            db = get_database()
            await db["vocabulary"].delete_many({"user_id": {"$in": [u1["user_id"], u2["user_id"]]}})
            await db["users"].delete_many({"user_id": {"$in": [u1["user_id"], u2["user_id"]]}})
        run_async(_clean())


def test_summary_length_variants_caching_and_translation():
    """Verify GET /jobs/{id}/summary supports tldr/bullets/detailed, caches results, and translates."""

    async def _setup():
        owner = await create_user(email=f"sum_o_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Sum O")
        other = await create_user(email=f"sum_x_{uuid.uuid4().hex[:8]}@echotag.ai", password_hash=hash_password("Pass1234!"), name="Sum X")
        jid = await create_job("summary.wav", "orig.wav", user_id=owner["user_id"], title="Systems Architecture")
        await update_job_transcript(jid, [
            {"start": 0.0, "end": 10.0, "speaker": "Host", "text": "Discusses audio normalization pipelines cleanly."},
            {"start": 10.0, "end": 20.0, "speaker": "Host", "text": "Covers caching INT8 models and embedding valleys."},
            {"start": 20.0, "end": 30.0, "speaker": "Host", "text": "Reviews Q4 benchmark targets and deployment plans."},
        ])
        await update_job_results(
            jid,
            [
                {"chapter_id": "ch-0", "start": 0.0, "end": 10.0, "title": "Normalization", "summary": "Covers 16kHz audio normalization.", "sentence_indices": [0]},
                {"chapter_id": "ch-1", "start": 10.0, "end": 20.0, "title": "Caching", "summary": "Explains INT8 memory caching.", "sentence_indices": [1]},
                {"chapter_id": "ch-2", "start": 20.0, "end": 30.0, "title": "Benchmarks", "summary": "Reviews latency evaluation targets.", "sentence_indices": [2]},
            ],
            [],
            [],
            summary="First overview sentence explains normalization pipelines. Second sentence explains caching and benchmarks. Third extra detail sentence.",
        )
        await update_job_status(jid, "done")
        return owner, other, jid

    owner, other, job_id = run_async(_setup())
    hdr_o = {"Authorization": f"Bearer {create_access_token({'sub': owner['user_id'], 'email': owner['email']})}"}
    hdr_x = {"Authorization": f"Bearer {create_access_token({'sub': other['user_id'], 'email': other['email']})}"}

    try:
        assert client.get(f"/api/v1/jobs/{job_id}/summary").status_code == 401
        assert client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_x).status_code == 404
        assert client.get("/api/v1/jobs/missing-id/summary", headers=hdr_o).status_code == 404
        assert client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_o, params={"length": "essay"}).status_code == 422

        bullets_res = client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_o, params={"length": "bullets"})
        assert bullets_res.status_code == 200
        b_data = bullets_res.json()
        assert b_data["length"] == "bullets"
        assert b_data["cached"] is False
        assert len(b_data["bullets"]) == 5

        # Second call served from cache
        cached_res = client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_o, params={"length": "bullets"})
        assert cached_res.status_code == 200
        assert cached_res.json()["cached"] is True

        # Detailed & translated via LLM mock
        det_res = client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_o, params={"length": "detailed"})
        assert det_res.status_code == 200
        assert "1. Normalization" in det_res.json()["summary"]

        with patch("pipeline.summary_variants.call_cloud_llm", return_value='{"summary": "Resumen detallado de sistemas.", "bullets": []}'):
            tr_res = client.get(f"/api/v1/jobs/{job_id}/summary", headers=hdr_o, params={"length": "tldr", "lang": "es"})
        assert tr_res.status_code == 200
        assert tr_res.json()["translated"] is True
        assert "Resumen" in tr_res.json()["summary"]

        stored = run_async(get_job(job_id))
        assert "bullets:en" in stored["summary_variants"]
        assert "tldr:es" in stored["summary_variants"]
    finally:
        async def _clean():
            await delete_job(job_id)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [owner["user_id"], other["user_id"]]}})
        run_async(_clean())
