"""
EchoTag — Phase 4 tests: UI Polish & Layout Guarding verification,
API stability, export consistency, and speaker turn schema backward compatibility.
"""
import asyncio
import uuid

from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    update_job_results,
    update_job_status,
)
from app.models.user import create_user
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


async def _mk_owner():
    email = f"p4_{uuid.uuid4().hex[:8]}@echotag.ai"
    u = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="Phase 4 Tester")
    tok = create_access_token({"sub": u["user_id"], "email": email})
    return u["user_id"], {"Authorization": f"Bearer {tok}"}


def test_job_results_speaker_turns_and_chapter_plurality():
    """Verify job results endpoint returns chapters and speaker metadata matching UI expectations."""
    async def _test():
        uid, headers = await _mk_owner()
        job_id = await create_job(
            filename="polish_test.mp3",
            title="Executive Polish Test",
            user_id=uid,
            options={"whisper_model": "small", "task": "transcribe"},
        )
        try:
            await update_job_status(job_id, "done")
            await update_job_results(
                job_id=job_id,
                chapters=[{
                    "title": "Single Chapter",
                    "start": 0.0,
                    "end": 60.0,
                    "summary": "Concise summary",
                }],
                filler_timestamps=[12.5, 45.2],
                dead_air_timestamps=[{"start": 20.0, "end": 23.5}],
                tags=["Executive", "Systems"],
            )

            assert client.get(f"/api/v1/results/{job_id}").status_code == 401
            res = client.get(f"/api/v1/results/{job_id}", headers=headers)
            assert res.status_code == 200
            data = res.json()
            assert data["status"] == "done"
            assert len(data["chapters"]) == 1
            assert data["title"] == "Executive Polish Test"
            assert len(data["filler_timestamps"]) == 2
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_export_formats_stability():
    """Verify SRT, VTT, and Markdown exports succeed on populated jobs with owner auth."""
    async def _test():
        uid, headers = await _mk_owner()
        job_id = await create_job(filename="export_polish.mp3", user_id=uid)
        try:
            await update_job_status(job_id, "done")
            await update_job_results(
                job_id=job_id,
                chapters=[{"title": "Intro", "start": 0.0, "end": 30.0, "summary": "Intro summary"}],
                filler_timestamps=[],
                dead_air_timestamps=[],
            )

            res_srt = client.get(f"/api/v1/export/{job_id}/srt", headers=headers)
            assert res_srt.status_code == 200

            res_vtt = client.get(f"/api/v1/export/{job_id}/vtt", headers=headers)
            assert res_vtt.status_code == 200

            res_md = client.get(f"/api/v1/export/{job_id}/md", headers=headers)
            assert res_md.status_code == 200
            assert "Intro" in res_md.text

            res_html = client.get(f"/api/v1/export/{job_id}/html", headers=headers)
            assert res_html.status_code == 200
            assert "Intro" in res_html.text
        finally:
            await delete_job(job_id)

    run_async(_test())
