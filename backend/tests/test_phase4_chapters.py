"""
EchoTag — Phase 4 Tests:
- Chapter editor (rename, merge_next, split at sentence) with auth/owner checks
- Selective summary recomputation & per-chapter lens staleness
- Chapter thumbnails (audio waveform PNG + video ffmpeg scene/midpoint fallback, secure serving, exports)
- Evaluation benchmark JSON storage & GET /evaluation (no fake numbers when missing)
"""
from __future__ import annotations

import asyncio
import shutil
import struct
import uuid
import wave
from pathlib import Path
from unittest.mock import patch

from app.api.v1.exports import _to_docx_bytes, _to_html, _to_pptx_bytes
from app.core.config import settings
from app.core.database import get_database
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import (
    create_job,
    create_share_token,
    delete_job,
    get_job,
    update_job_lens_output,
    update_job_results,
    update_job_status,
    update_job_transcript,
)
from app.models.user import create_user
from fastapi.testclient import TestClient
from pipeline.evaluation import run_benchmark
from pipeline.thumbnails import generate_chapter_thumbnails

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _write_test_wav(path: Path, duration_s: float = 12.0, sample_rate: int = 8000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = int(duration_s * sample_rate)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack("<" + "h" * frames, *([1200 if i % 40 < 20 else -1200 for i in range(frames)])))


def _seed_editable_job():
    async def _setup():
        owner = await create_user(
            email=f"ch_owner_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Chapter Owner",
        )
        other = await create_user(
            email=f"ch_other_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Other User",
        )
        job_id = await create_job(
            "editable_lecture.wav",
            "original.wav",
            user_id=owner["user_id"],
            title="Editable Lecture",
        )
        wav_path = settings.UPLOAD_DIR / job_id / "original.wav"
        _write_test_wav(wav_path, duration_s=12.0)

        transcript = [
            {"start": 0.0, "end": 3.0, "speaker": "Host", "text": "Introduces latency optimization goals cleanly."},
            {"start": 3.0, "end": 6.0, "speaker": "Host", "text": "Explains INT8 quantized caching in detail."},
            {"start": 6.0, "end": 9.0, "speaker": "Guest", "text": "Compares TextTiling cosine valleys against baselines."},
            {"start": 9.0, "end": 12.0, "speaker": "Guest", "text": "Wraps up evaluation metrics and deployment checks."},
        ]
        chapters = [
            {
                "chapter_id": "ch-0",
                "start": 0.0,
                "end": 3.0,
                "title": "Introduction",
                "summary": "Original summary zero.",
                "sentence_indices": [0],
            },
            {
                "chapter_id": "ch-1",
                "start": 3.0,
                "end": 9.0,
                "title": "Core Architecture",
                "summary": "Original summary one.",
                "sentence_indices": [1, 2],
            },
            {
                "chapter_id": "ch-2",
                "start": 9.0,
                "end": 12.0,
                "title": "Wrap Up",
                "summary": "Original summary two.",
                "sentence_indices": [3],
            },
        ]
        chapters = generate_chapter_thumbnails(
            job_id,
            chapters,
            original_filename="editable_lecture.wav",
            original_rel_path="original.wav",
        )
        await update_job_transcript(job_id, transcript)
        await update_job_results(job_id, chapters, [], [])
        await update_job_lens_output(
            job_id,
            "study",
            {"generated_by": "local", "generated_at": "2026-12-08T00:00:00Z", "stale": False, "items": {"sections": []}},
            sync_study_guide=True,
        )
        await update_job_status(job_id, "done")
        share_tok = await create_share_token(job_id)
        return owner, other, job_id, share_tok

    return run_async(_setup())


def _cleanup_job_and_users(job_id: str, user_ids: list[str]) -> None:
    async def _clean():
        await delete_job(job_id)
        shutil.rmtree(settings.UPLOAD_DIR / job_id, ignore_errors=True)
        db = get_database()
        await db["users"].delete_many({"user_id": {"$in": user_ids}})

    run_async(_clean())


def test_chapter_editor_auth_selective_recompute_and_stale_lenses():
    """Test 401/403/404/422, rename, split, merge_next, selective summarization, and lens staleness."""
    owner, other, job_id, _ = _seed_editable_job()
    owner_tok = create_access_token({"sub": owner["user_id"], "email": owner["email"]})
    other_tok = create_access_token({"sub": other["user_id"], "email": other["email"]})
    owner_hdr = {"Authorization": f"Bearer {owner_tok}"}
    other_hdr = {"Authorization": f"Bearer {other_tok}"}

    try:
        # 1. Auth & ownership & missing job
        assert client.put(
            f"/api/v1/jobs/{job_id}/chapters",
            json={"action": "rename", "chapter_id": "ch-0", "title": "New"},
        ).status_code == 401
        assert client.put(
            f"/api/v1/jobs/{job_id}/chapters",
            headers=other_hdr,
            json={"action": "rename", "chapter_id": "ch-0", "title": "Hack"},
        ).status_code == 404
        assert client.put(
            f"/api/v1/jobs/missing-{uuid.uuid4().hex[:6]}/chapters",
            headers=owner_hdr,
            json={"action": "rename", "chapter_id": "ch-0", "title": "Missing"},
        ).status_code == 404

        # 2. Validation errors -> 422
        assert client.put(
            f"/api/v1/jobs/{job_id}/chapters",
            headers=owner_hdr,
            json={"action": "rename", "chapter_id": "ch-0", "title": "   "},
        ).status_code == 422
        assert client.put(
            f"/api/v1/jobs/{job_id}/chapters",
            headers=owner_hdr,
            json={"action": "merge_next", "chapter_id": "ch-2"},
        ).status_code == 422
        assert client.put(
            f"/api/v1/jobs/{job_id}/chapters",
            headers=owner_hdr,
            json={"action": "split", "chapter_id": "ch-1", "sentence_index": 1},
        ).status_code == 422

        # 3. Rename ch-0: does NOT recompute summary, marks study lens stale for ch-0
        with patch("pipeline.chapter_editor.summarize") as mock_sum:
            ren_res = client.put(
                f"/api/v1/jobs/{job_id}/chapters",
                headers=owner_hdr,
                json={"action": "rename", "chapter_id": "ch-0", "title": "Updated Intro"},
            )
            assert ren_res.status_code == 200
            mock_sum.assert_not_called()
            data = ren_res.json()
            assert data["chapters"][0]["title"] == "Updated Intro"
            assert data["chapters"][0]["summary"] == "Original summary zero."
            assert data["lens_outputs"]["study"]["stale"] is True
            assert "ch-0" in data["lens_outputs"]["study"]["stale_chapter_ids"]

        # 4. Split ch-1 at sentence_index=2: recomputes ONLY the two split halves (2 calls), ch-0 and ch-2 untouched
        with patch("pipeline.chapter_editor.summarize", side_effect=[
            {"title": "Caching Deep Dive", "summary": "Recomputed left split summary."},
            {"title": "TextTiling Valleys", "summary": "Recomputed right split summary."},
        ]) as mock_sum:
            split_res = client.put(
                f"/api/v1/jobs/{job_id}/chapters",
                headers=owner_hdr,
                json={"action": "split", "chapter_id": "ch-1", "sentence_index": 2},
            )
            assert split_res.status_code == 200
            assert mock_sum.call_count == 2
            split_data = split_res.json()
            assert len(split_data["chapters"]) == 4
            assert split_data["chapters"][0]["summary"] == "Original summary zero."
            assert split_data["chapters"][1]["summary"] == "Recomputed left split summary."
            assert split_data["chapters"][2]["summary"] == "Recomputed right split summary."
            assert split_data["chapters"][3]["summary"] == "Original summary two."

        # 5. Merge ch-0 with next chapter: recomputes ONLY the merged chapter (1 call)
        with patch("pipeline.chapter_editor.summarize", return_value={
            "title": "Combined Opening",
            "summary": "Recomputed merged chapter summary.",
        }) as mock_sum:
            merge_res = client.put(
                f"/api/v1/jobs/{job_id}/chapters",
                headers=owner_hdr,
                json={"action": "merge_next", "chapter_id": "ch-0"},
            )
            assert merge_res.status_code == 200
            assert mock_sum.call_count == 1
            merge_data = merge_res.json()
            assert len(merge_data["chapters"]) == 3
            assert merge_data["chapters"][0]["summary"] == "Recomputed merged chapter summary."
            assert merge_data["chapters"][2]["summary"] == "Original summary two."
    finally:
        _cleanup_job_and_users(job_id, [owner["user_id"], other["user_id"]])


def test_chapter_thumbnails_serving_exports_and_video_fallback(tmp_path, monkeypatch):
    """Verify audio waveform thumbnails, video ffmpeg scene->midpoint fallback, serving auth, and export embedding."""
    owner, other, job_id, share_tok = _seed_editable_job()
    owner_tok = create_access_token({"sub": owner["user_id"], "email": owner["email"]})
    other_tok = create_access_token({"sub": other["user_id"], "email": other["email"]})

    try:
        stored = run_async(get_job(job_id))
        assert stored is not None
        assert len(stored["chapters"]) == 3
        thumb_rel = stored["chapters"][0]["thumbnail_path"]
        assert thumb_rel and (settings.UPLOAD_DIR / job_id / thumb_rel).exists()

        # Serving security & access paths
        url = f"/api/v1/jobs/{job_id}/chapters/ch-0/thumbnail"
        assert client.get(url).status_code == 401
        assert client.get(url, headers={"Authorization": f"Bearer {other_tok}"}).status_code == 404
        assert client.get(f"/api/v1/jobs/{job_id}/chapters/nonexistent/thumbnail", headers={"Authorization": f"Bearer {owner_tok}"}).status_code == 404
        assert client.get(f"/api/v1/jobs/{job_id}/chapters/bad.id/thumbnail", headers={"Authorization": f"Bearer {owner_tok}"}).status_code == 422

        ok_header = client.get(url, headers={"Authorization": f"Bearer {owner_tok}"})
        assert ok_header.status_code == 200
        assert ok_header.headers["content-type"].startswith("image/png")

        # Main JWT in URL ?token= must be rejected on thumbnails (use Bearer header or share_token)
        assert client.get(url, params={"token": owner_tok}).status_code == 401

        ok_share = client.get(url, params={"share_token": share_tok})
        assert ok_share.status_code == 200

        # Exports embed thumbnails cleanly
        html_out = _to_html(stored)
        assert "data:image/png;base64," in html_out
        pptx_bytes = _to_pptx_bytes(stored)
        assert len(pptx_bytes) > 5000
        docx_bytes = _to_docx_bytes(stored)
        assert len(docx_bytes) > 5000

        # Video keyframe scene detection -> midpoint fallback test
        monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
        vid_job = f"vid-{uuid.uuid4().hex[:6]}"
        vid_dir = tmp_path / vid_job
        vid_dir.mkdir(parents=True, exist_ok=True)
        (vid_dir / "original.mp4").write_bytes(b"fake-mp4-container")

        calls: list[list[str]] = []

        def _fake_ffmpeg(cmd, **_kwargs):
            calls.append(cmd)
            out_file = Path(cmd[-1])
            if any("gt(scene" in str(arg) for arg in cmd):
                # Simulate no scene change found in scene pass
                return
            # Midpoint fallback writes JPEG header bytes
            out_file.parent.mkdir(parents=True, exist_ok=True)
            out_file.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 300)
            return

        with patch("pipeline.thumbnails.shutil.which", return_value="ffmpeg"), patch("pipeline.thumbnails.subprocess.run", side_effect=_fake_ffmpeg):
            vid_chapters = generate_chapter_thumbnails(
                vid_job,
                [{"chapter_id": "vch-0", "start": 10.0, "end": 20.0, "title": "Video Ch"}],
                original_filename="demo.mp4",
                original_rel_path="original.mp4",
            )
        assert len(calls) == 2
        assert "-ss" in calls[1]
        assert "15.000" in calls[1]  # midpoint of [10.0, 20.0]
        assert vid_chapters[0]["thumbnail_path"] == "thumbnails/vch-0.jpg"
        assert (vid_dir / "thumbnails" / "vch-0.jpg").exists()
    finally:
        _cleanup_job_and_users(job_id, [owner["user_id"], other["user_id"]])


def test_evaluation_endpoint_missing_vs_stored(tmp_path, monkeypatch):
    """Verify GET /evaluation returns no fake numbers when absent, and real stored metrics once benchmark writes JSON."""
    bench_file = tmp_path / "benchmark_results.json"
    monkeypatch.setattr(settings, "BENCHMARK_RESULTS_PATH", bench_file)

    missing_res = client.get("/api/v1/evaluation")
    assert missing_res.status_code == 200
    missing_data = missing_res.json()
    assert missing_data["available"] is False
    assert missing_data["results"] is None
    assert "python -m pipeline.evaluation" in missing_data["command"]

    written = run_benchmark(output_path=bench_file, use_segmentation_model=False)
    assert bench_file.exists()
    assert "wer" in written and "pk" in written and "windowdiff" in written

    stored_res = client.get("/api/v1/evaluation")
    assert stored_res.status_code == 200
    stored_data = stored_res.json()
    assert stored_data["available"] is True
    assert stored_data["results"]["wer"] == written["wer"]
    assert stored_data["results"]["pk"] == written["pk"]
    assert stored_data["results"]["windowdiff"] == written["windowdiff"]
