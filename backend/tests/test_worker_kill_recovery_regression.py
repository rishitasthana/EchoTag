"""Regression test: worker_ready sweeps mid-flight interrupted jobs to failed so Retry works."""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app.worker.tasks import _on_worker_ready, recover_worker_interrupted_jobs


def test_recover_worker_interrupted_jobs_marks_midflight_failed_excluding_active() -> None:
    captured_filter: list[dict] = []
    captured_update: list[dict] = []

    async def _fake_update_many(filt, update, **_kwargs):
        captured_filter.append(filt)
        captured_update.append(update)
        return MagicMock(modified_count=1)

    fake_col = MagicMock()
    fake_col.update_many = AsyncMock(side_effect=_fake_update_many)

    fake_inspect = MagicMock()
    fake_inspect.active.return_value = {
        "worker-other": [
            {"name": "echotag.process_audio", "args": ["active-job-2"], "kwargs": {}},
        ]
    }

    with (
        patch("app.core.database.get_database", return_value={"jobs": fake_col}),
        patch("app.worker.celery_app.celery_app.control.inspect", return_value=fake_inspect),
    ):
        count = asyncio.run(recover_worker_interrupted_jobs())

    assert count == 1
    assert captured_filter
    filt = captured_filter[0]
    assert set(filt["status"]["$in"]) == {"processing", "transcribing", "segmenting", "summarizing"}
    assert "queued" not in filt["status"]["$in"]
    assert "active-job-2" in filt["job_id"]["$nin"]
    assert captured_update[0]["$set"]["status"] == "failed"
    assert captured_update[0]["$set"]["failed_stage"] == "worker_interrupted"


def test_on_worker_ready_invokes_recovery() -> None:
    with patch("app.worker.tasks.recover_worker_interrupted_jobs", new=AsyncMock(return_value=2)) as mock_rec:
        _on_worker_ready()
    mock_rec.assert_called_once()
