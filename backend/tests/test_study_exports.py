"""
EchoTag — Tests for Hybrid AI Study Generator, PPTX/DOCX exports, and study-guide endpoint.
"""
import asyncio
import uuid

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
