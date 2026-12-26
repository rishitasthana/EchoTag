"""
EchoTag — Tests for Hybrid AI Study Generator, PPTX/DOCX exports, and study-guide endpoint.
"""
import asyncio
import uuid

from app.api.v1.exports import _authorized_export_job_dep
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
from pipeline.study_generator import generate_study_guide

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_study_guide_and_pptx_docx_exports():
    """Verify study guide generation plus downloadable PPTX and DOCX outputs with owner auth."""
    async def _test():
        email = f"study_exp_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="Study Export User")
        headers = {"Authorization": f"Bearer {create_access_token({'sub': user['user_id'], 'email': email})}"}
        job_id = await create_job(
            filename="edge_ai_lecture.mp4",
            title="Edge AI Lecture",
            user_id=user["user_id"],
        )
        try:
            await update_job_transcript(
                job_id,
                [
                    {"start": 0.0, "end": 18.0, "speaker": "Host", "text": "Voice AI reduces cloud latency using quantized integer models."},
                    {"start": 18.0, "end": 42.0, "speaker": "Guest", "text": "TextTiling detects semantic valleys across MiniLM sentence embeddings."},
                ],
            )
            await update_job_results(
                job_id=job_id,
                chapters=[
                    {"start": 0.0, "end": 42.0, "title": "Edge Quantization & TextTiling", "summary": "Explains local INT8 quantization and semantic valley detection.", "sentence_indices": [0, 1]},
                ],
                filler_timestamps=[],
                dead_air_timestamps=[],
                tags=["AI", "Edge"],
            )
            await update_job_status(job_id, "done")

            # Generate / refresh study guide
            sg_res = client.post(f"/api/v1/jobs/{job_id}/study-guide", headers=headers)
            assert sg_res.status_code == 200
            guide = sg_res.json()["study_guide"]
            assert guide["explanation"]["simple_summary"]
            assert len(guide["study_notes"]["sections"]) >= 1
            assert len(guide["cue_cards"]) >= 1
            assert len(guide["mcq_questions"]) >= 1
            assert len(guide["qa_pairs"]) >= 1
            assert len(guide["ppt_slides"]) >= 2

            # Fetch /results should include media_type == video and study_guide
            res_job = client.get(f"/api/v1/results/{job_id}", headers=headers)
            assert res_job.status_code == 200
            payload = res_job.json()
            assert payload["media_type"] == "video"
            assert "explanation" in payload["study_guide"]

            # Test PPTX export
            pptx_res = client.get(f"/api/v1/export/{job_id}/pptx", headers=headers)
            assert pptx_res.status_code == 200
            assert "presentationml" in pptx_res.headers["content-type"]
            assert pptx_res.content[:2] == b"PK"

            # Test DOCX export
            docx_res = client.get(f"/api/v1/export/{job_id}/docx", headers=headers)
            assert docx_res.status_code == 200
            assert "wordprocessingml" in docx_res.headers["content-type"]
            assert docx_res.content[:2] == b"PK"
        finally:
            await delete_job(job_id)
            db = get_database()
            await db["users"].delete_one({"user_id": user["user_id"]})

    run_async(_test())


def test_study_material_covers_the_whole_of_a_long_recording():
    """Slides, takeaways and key terms come from every part of the recording, not only its start."""
    chapters = [
        {"chapter_id": f"ch-{i}", "start": i * 100.0, "end": i * 100.0 + 100, "title": f"Topic {i}", "summary": f"Summary {i}."}
        for i in range(40)
    ]
    guide = generate_study_guide({"job_id": "x", "title": "Long", "chapters": chapters, "transcript": []})
    assert {s["chapter_id"] for s in guide["ppt_slides"] if s.get("chapter_id")} == {c["chapter_id"] for c in chapters}
    takeaways = guide["explanation"]["key_takeaways"]
    assert len(takeaways) == 6
    assert takeaways[-1].startswith("Topic 33")


def test_exports_work_with_titles_outside_ascii():
    """Video titles often hold emoji or other scripts, which plain HTTP headers can't carry."""
    title = 'आवाज़ | "Q&A" <b>😀'
    job = {
        "job_id": "unicode-export", "status": "done", "title": title, "filename": title, "language": "hi",
        "chapters": [{"chapter_id": "ch-0", "start": 0.0, "end": 9.0, "title": "One <i>", "summary": "First\tpart.\nMore."}],
        "transcript": [{"start": 0.0, "end": 9.0, "speaker": "A", "text": "a < b"}],
    }
    app.dependency_overrides[_authorized_export_job_dep] = lambda: job
    try:
        for fmt in ("srt", "vtt", "txt", "md", "html", "json", "pptx", "docx", "cards"):
            res = client.get(f"/api/v1/export/unicode-export/{fmt}")
            assert res.status_code == 200, fmt
            if fmt == "html":
                assert "<b>" not in res.text and "a &lt; b" in res.text
            if fmt == "cards":
                rows = [line.split("\t") for line in res.text.splitlines()]
                assert rows and all(len(row) == 2 and all(row) for row in rows)
    finally:
        app.dependency_overrides.pop(_authorized_export_job_dep)


def test_chapter_titles_do_not_stop_in_the_middle_of_a_phrase():
    from pipeline.summarization import _tidy_title

    assert _tidy_title("Leaves are adapted for photosynthesis in a number of ways to absorb light energy. Leaves") == (
        "Leaves are adapted for photosynthesis in a number of ways"
    )
    assert _tidy_title("Plants make food in their leaves, specifically in chloroplasts of leaves containing") == (
        "Plants make food in their leaves"
    )
    assert _tidy_title("Photosynthesis is like the ultimate energy cycle. Plants need sunlight to make") == (
        "Photosynthesis is like the ultimate energy cycle"
    )
    assert _tidy_title("Deep learning") == "Deep learning"


def test_key_terms_are_not_repeated():
    chapters = [
        {"chapter_id": f"ch-{i}", "start": i * 10.0, "end": i * 10.0 + 10, "title": "Chlorophyll", "summary": "Chlorophyll will absorb light."}
        for i in range(3)
    ]
    guide = generate_study_guide({"job_id": "x", "title": "T", "chapters": chapters, "transcript": []})
    terms = [t["term"].lower() for t in guide["study_notes"]["key_terms"]]
    assert "chlorophyll" in terms and "will" not in terms
    assert len(terms) == len(set(terms))
