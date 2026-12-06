"""
Regression test for VERIFY-API-DEMO-COLD-LATENCY:
Ensure ensure_demo_recording returns fast (<2s) without blocking the event loop
even when compute_embeddings is cold and slow (e.g. cold HuggingFace download).
"""
import asyncio
import shutil
import time
import uuid
from unittest.mock import patch

from app.core.config import settings
from app.models.job import delete_job
from app.services.demo_seed import ensure_demo_recording


def run_async(coro):
    return asyncio.run(coro)


def test_demo_seeding_does_not_block_on_cold_embedding_model():
    uid = f"cold-demo-{uuid.uuid4().hex[:8]}"

    def _slow_compute(transcript, chapters):
        time.sleep(3.5)
        return transcript, chapters

    async def _run():
        try:
            with patch("app.services.demo_seed.compute_embeddings", side_effect=_slow_compute):
                t0 = time.perf_counter()
                doc = await ensure_demo_recording(uid)
                elapsed = time.perf_counter() - t0
                assert doc is not None
                assert doc["status"] == "done"
                assert "overview" in doc["lens_outputs"]
                assert "study" in doc["lens_outputs"]
                assert elapsed < 2.5, f"ensure_demo_recording blocked for {elapsed:.2f}s waiting on cold embeddings"
        finally:
            await delete_job(f"demo-neural-systems-{uid[:8]}")
            shutil.rmtree(settings.UPLOAD_DIR / f"demo-neural-systems-{uid[:8]}", ignore_errors=True)

    run_async(_run())
