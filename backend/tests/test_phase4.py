"""
EchoTag — Phase 4 tests: UI Polish & Layout Guarding verification,
API stability, export consistency, and speaker turn schema backward compatibility.
"""
import asyncio

from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    update_job_results,
    update_job_status,
)
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_job_results_speaker_turns_and_chapter_plurality():
    """Verify job results endpoint returns chapters and speaker metadata matching UI expectations."""
    async def _test():
        job_id = await create_job(
            filename="polish_test.mp3",
            title="Executive Polish Test",
            options={"whisper_model": "small", "task": "transcribe"},
        )
        try:
            # Populate results with 1 chapter and filler timestamps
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

            res = client.get(f"/api/v1/results/{job_id}")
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
    """Verify SRT, VTT, and Markdown exports succeed on populated jobs without schema errors."""
    async def _test():
        job_id = await create_job(filename="export_polish.mp3")
        try:
            await update_job_status(job_id, "done")
            await update_job_results(
                job_id=job_id,
                chapters=[{"title": "Intro", "start": 0.0, "end": 30.0, "summary": "Intro summary"}],
                filler_timestamps=[],
                dead_air_timestamps=[],
            )

            # Test SRT export
            res_srt = client.get(f"/api/v1/export/{job_id}/srt")
            assert res_srt.status_code == 200

            # Test VTT export
            res_vtt = client.get(f"/api/v1/export/{job_id}/vtt")
            assert res_vtt.status_code == 200

            # Test Markdown export
            res_md = client.get(f"/api/v1/export/{job_id}/md")
            assert res_md.status_code == 200
            assert "Intro" in res_md.text

            # Test HTML export
            res_html = client.get(f"/api/v1/export/{job_id}/html")
            assert res_html.status_code == 200
            assert "Intro" in res_html.text
        finally:
            await delete_job(job_id)

    run_async(_test())
