"""
EchoTag — Phase 1 Tests: Lens Data Model, Chapter-Based Map-Reduce,
Meeting/Podcast/Study Generators, LLM Pydantic Validation + Retry Fallback,
Auth/Owner/Rate-Limit Guards, Content Heuristic, and Migration.
"""
from __future__ import annotations

import asyncio
import json
import uuid
from unittest.mock import patch

from app.core.config import settings
from app.core.rate_limit import reset_rate_limits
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
from pipeline.lens_heuristic import infer_suggested_lens
from pipeline.podcast_generator import verify_verbatim_quote
from scripts.migrate_lenses import migrate_lenses

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _sample_transcript():
    return [
        {
            "start": 0.0,
            "end": 18.0,
            "speaker": "Speaker 1",
            "text": "Welcome back to the podcast. We decided to ship INT8 quantization by Friday to cut latency in half.",
        },
        {
            "start": 18.0,
            "end": 40.0,
            "speaker": "Speaker 2",
            "text": "Agreed. Marcus will benchmark the cache latency by Tuesday, and let's follow up at next sprint review.",
        },
        {
            "start": 40.0,
            "end": 65.0,
            "speaker": "Speaker 1",
            "text": "Adaptive TextTiling detects semantic valleys across MiniLM sentence embeddings without arbitrary slicing.",
        },
    ]


def _sample_chapters():
    return [
        {
            "chapter_id": "ch-0",
            "start": 0.0,
            "end": 40.0,
            "title": "Latency Decisions & Action Plan",
            "summary": "Team decided to deploy INT8 quantization by Friday with benchmarks due Tuesday.",
            "sentence_indices": [0, 1],
        },
        {
            "chapter_id": "ch-1",
            "start": 40.0,
            "end": 65.0,
            "title": "Semantic TextTiling Chaptering",
            "summary": "Explains sliding-window cosine similarity valleys on MiniLM embeddings.",
            "sentence_indices": [2],
        },
    ]


def test_lens_endpoints_auth_owner_validation_and_generation():
    """Verify 401, 403, 404, 422, 429, full & partial generation, GET/PUT lens, and alias."""
    reset_rate_limits()

    async def _test():
        owner = await create_user(
            email=f"lens_owner_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Lens Owner",
        )
        other = await create_user(
            email=f"lens_other_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Other User",
        )
        owner_token = create_access_token({"sub": owner["user_id"], "email": owner["email"]})
        other_token = create_access_token({"sub": other["user_id"], "email": other["email"]})

        job_id = await create_job(
            filename="phase1_lens_demo.mp3",
            title="Architecture & Planning",
            user_id=owner["user_id"],
        )
        try:
            await update_job_transcript(job_id, _sample_transcript())
            await update_job_results(
                job_id=job_id,
                chapters=_sample_chapters(),
                filler_timestamps=[],
                dead_air_timestamps=[],
                tags=["Architecture", "Planning"],
            )
            await update_job_status(job_id, "done")

            # 1. Unauthenticated -> 401
            assert client.post(f"/api/v1/jobs/{job_id}/lens/study/generate").status_code == 401
            assert client.get(f"/api/v1/jobs/{job_id}/lens/study").status_code == 401
            assert client.put(f"/api/v1/jobs/{job_id}/lens", json={"lens": "study"}).status_code == 401

            # 2. Wrong user -> 404 (uniform non-enumeration per S2)
            r404_other = client.post(
                f"/api/v1/jobs/{job_id}/lens/study/generate",
                headers={"Authorization": f"Bearer {other_token}"},
            )
            assert r404_other.status_code == 404

            # 3. Missing job -> 404
            r404 = client.post(
                "/api/v1/jobs/nonexistent-job-999/lens/study/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert r404.status_code == 404

            # 4. Bad lens / bad chapter_ids / bad PUT body -> 422
            assert client.post(
                f"/api/v1/jobs/{job_id}/lens/invalidlens/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
            ).status_code == 422
            assert client.post(
                f"/api/v1/jobs/{job_id}/lens/study/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
                json={"chapter_ids": ["nonexistent-ch"]},
            ).status_code == 422
            assert client.put(
                f"/api/v1/jobs/{job_id}/lens",
                headers={"Authorization": f"Bearer {owner_token}"},
                json={"lens": "invalidlens"},
            ).status_code == 422

            # 5. Ungenerated lens -> 404 on GET
            assert client.get(
                f"/api/v1/jobs/{job_id}/lens/meeting",
                headers={"Authorization": f"Bearer {owner_token}"},
            ).status_code == 404

            # 6. Full study lens generation -> chapter-tagged items + strict MCQs
            gen_study = client.post(
                f"/api/v1/jobs/{job_id}/lens/study/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert gen_study.status_code == 200
            study_env = gen_study.json()
            assert study_env["generated_by"] == "local"
            assert study_env["stale"] is False
            items = study_env["items"]
            assert len(items["study_notes"]["sections"]) == 2
            for sec in items["study_notes"]["sections"]:
                assert sec["chapter_id"] in ("ch-0", "ch-1")
                assert sec["end"] >= sec["start"]
            for mcq in items["mcq_questions"]:
                assert len(mcq["options"]) == 4
                assert 0 <= mcq["correct_index"] <= 3
                assert mcq["explanation"].strip()
                assert mcq["chapter_id"] in ("ch-0", "ch-1")
                assert 0.0 <= mcq["timestamp"] <= 66.0

            # 7. Partial chapter_ids regeneration preserves ch-0
            partial = client.post(
                f"/api/v1/jobs/{job_id}/lens/study/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
                json={"chapter_ids": ["ch-1"]},
            )
            assert partial.status_code == 200
            p_sections = partial.json()["items"]["study_notes"]["sections"]
            assert [s["chapter_id"] for s in p_sections] == ["ch-0", "ch-1"]

            # 8. Meeting lens generation
            gen_meet = client.post(
                f"/api/v1/jobs/{job_id}/lens/meeting/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert gen_meet.status_code == 200
            meet_items = gen_meet.json()["items"]
            assert len(meet_items["decisions"]) >= 1
            assert len(meet_items["action_items"]) >= 1
            assert any(ai.get("due_date") for ai in meet_items["action_items"])
            assert "Meeting Minutes" in meet_items["meeting_minutes"]

            # 9. Podcast lens generation + formatted chapter list + verbatim quotes
            gen_pod = client.post(
                f"/api/v1/jobs/{job_id}/lens/podcast/generate",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert gen_pod.status_code == 200
            pod_items = gen_pod.json()["items"]
            assert pod_items["chapter_list"] == [
                "00:00 Latency Decisions & Action Plan",
                "00:40 Semantic TextTiling Chaptering",
            ]
            assert len(pod_items["quotable_moments"]) >= 1
            for q in pod_items["quotable_moments"]:
                assert verify_verbatim_quote(q["quote"], _sample_transcript()) is not None

            # 10. GET & PUT /lens
            put_res = client.put(
                f"/api/v1/jobs/{job_id}/lens",
                headers={"Authorization": f"Bearer {owner_token}"},
                json={"lens": "podcast"},
            )
            assert put_res.status_code == 200
            assert put_res.json()["lens"] == "podcast"

            get_res = client.get(
                f"/api/v1/jobs/{job_id}/lens/podcast",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert get_res.status_code == 200
            assert get_res.json()["lens"] == "podcast"

            # 11. /study-guide alias still works
            alias_res = client.post(
                f"/api/v1/jobs/{job_id}/study-guide",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert alias_res.status_code == 200
            assert "cue_cards" in alias_res.json()["study_guide"]

            # 12. Rate limit 429 check
            reset_rate_limits()
            with patch.object(settings, "LENS_RATE_LIMIT_PER_MIN", 2):
                assert client.post(
                    f"/api/v1/jobs/{job_id}/lens/overview/generate",
                    headers={"Authorization": f"Bearer {owner_token}"},
                ).status_code == 200
                assert client.post(
                    f"/api/v1/jobs/{job_id}/lens/overview/generate",
                    headers={"Authorization": f"Bearer {owner_token}"},
                ).status_code == 200
                r429 = client.post(
                    f"/api/v1/jobs/{job_id}/lens/overview/generate",
                    headers={"Authorization": f"Bearer {owner_token}"},
                )
                assert r429.status_code == 429
        finally:
            reset_rate_limits()
            await delete_job(job_id)

    run_async(_test())


def test_llm_pydantic_retry_and_local_fallback():
    """Invalid LLM MCQ output triggers exactly 1 retry per chapter then falls back locally."""
    bad_payload = json.dumps({
        "simple_explanation": "Bad test",
        "key_takeaways": ["One"],
        "note_bullets": ["Bullet"],
        "key_terms": [],
        "cue_cards": [],
        "mcq_questions": [{"id": "q1", "question": "Bad?", "options": ["Only two", "Options"], "correct_index": 5, "explanation": "", "chapter_id": "ch-0", "start": 0, "end": 10, "timestamp": 9999}],
        "qa_pairs": [],
    })

    async def _test():
        owner = await create_user(
            email=f"retry_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Retry Tester",
        )
        tok = create_access_token({"sub": owner["user_id"], "email": owner["email"]})
        job_id = await create_job(filename="retry.mp3", user_id=owner["user_id"])
        try:
            await update_job_transcript(job_id, _sample_transcript()[:2])
            await update_job_results(
                job_id=job_id,
                chapters=[_sample_chapters()[0]],
                filler_timestamps=[],
                dead_air_timestamps=[],
            )
            await update_job_status(job_id, "done")

            reset_rate_limits()
            with (
                patch.object(settings, "GEMINI_API_KEY", "fake-test-key"),
                patch("pipeline.lens_common.call_cloud_llm", return_value=bad_payload) as mock_llm,
            ):
                res = client.post(
                    f"/api/v1/jobs/{job_id}/lens/study/generate",
                    headers={"Authorization": f"Bearer {tok}"},
                )
                assert res.status_code == 200
                # 1 initial call + 1 retry = 2 calls before graceful local fallback
                assert mock_llm.call_count == 2
                data = res.json()
                assert data["generated_by"] == "local"
                assert len(data["items"]["mcq_questions"][0]["options"]) == 4
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_podcast_drops_hallucinated_quotes():
    """Verify LLM podcast quotes that are not verbatim transcript substrings get dropped."""
    fake_llm_podcast = json.dumps({
        "chapter_note": "Summary of quantization.",
        "quotable_moments": [
            {
                "id": "q-real",
                "quote": "We decided to ship INT8 quantization by Friday",
                "speaker": "Speaker 1",
                "chapter_id": "ch-0",
                "start": 0.0,
                "end": 18.0,
                "timestamp": 0.0,
                "time_formatted": "00:00",
            },
            {
                "id": "q-fake",
                "quote": "This completely fabricated quote never occurred in any segment",
                "speaker": "Speaker 1",
                "chapter_id": "ch-0",
                "start": 0.0,
                "end": 18.0,
                "timestamp": 0.0,
                "time_formatted": "00:00",
            },
        ],
    })

    async def _test():
        owner = await create_user(
            email=f"podquote_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Pod Tester",
        )
        tok = create_access_token({"sub": owner["user_id"], "email": owner["email"]})
        job_id = await create_job(filename="pod_verify.mp3", user_id=owner["user_id"])
        try:
            await update_job_transcript(job_id, _sample_transcript()[:2])
            await update_job_results(
                job_id=job_id,
                chapters=[_sample_chapters()[0]],
                filler_timestamps=[],
                dead_air_timestamps=[],
            )
            await update_job_status(job_id, "done")

            reset_rate_limits()
            with (
                patch.object(settings, "OPENAI_API_KEY", "fake-openai-key"),
                patch("pipeline.lens_common.call_cloud_llm", return_value=fake_llm_podcast),
            ):
                res = client.post(
                    f"/api/v1/jobs/{job_id}/lens/podcast/generate",
                    headers={"Authorization": f"Bearer {tok}"},
                )
                assert res.status_code == 200
                quotes = res.json()["items"]["quotable_moments"]
                assert len(quotes) == 1
                assert quotes[0]["id"] == "q-real"
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_content_type_heuristic_and_migration():
    """Verify content-type heuristic classification and non-destructive migrate_lenses script."""
    meeting_tr = [
        {"start": 0, "end": 10, "speaker": "Speaker 1", "text": "Here is the sprint agenda and action item deadline."},
        {"start": 10, "end": 20, "speaker": "Speaker 2", "text": "We decided to assign that blocker owner today?"},
    ]
    assert infer_suggested_lens(meeting_tr, [{"title": "Agenda", "start": 0, "end": 20}], duration=900) == "meeting"

    study_tr = [
        {"start": 0, "end": 30, "speaker": "Lecturer", "text": "In this lecture chapter, let us learn the neural algorithm theorem."},
    ]
    assert infer_suggested_lens(study_tr, [{"start": 0, "end": 10}, {"start": 10, "end": 20}, {"start": 20, "end": 30}], duration=600) == "study"

    async def _test_mig():
        job_id = await create_job(filename="legacy_mig.mp3", title="Legacy Job")
        try:
            from app.core.database import get_database
            db = get_database()
            await db["jobs"].update_one(
                {"job_id": job_id},
                {
                    "$unset": {"lens": "", "suggested_lens": "", "lens_outputs": ""},
                    "$set": {
                        "status": "done",
                        "study_guide": {"engine": "local-nlp", "cue_cards": [{"id": "c1"}]},
                        "chapters": [{"start": 0.0, "end": 20.0, "title": "Old Ch", "summary": "Old summary"}],
                    },
                },
            )
            await migrate_lenses(db=db)
            migrated = await get_job(job_id)
            assert migrated["lens"] == "overview"
            assert migrated["suggested_lens"] in ("overview", "study", "meeting", "podcast")
            assert migrated["chapters"][0]["chapter_id"] == "ch-0"
            assert "study" in migrated["lens_outputs"]
            assert migrated["lens_outputs"]["study"]["items"]["cue_cards"] == [{"id": "c1"}]
            # Non-destructive check: original study_guide remains intact
            assert migrated["study_guide"]["cue_cards"] == [{"id": "c1"}]
        finally:
            await delete_job(job_id)

    run_async(_test_mig())
