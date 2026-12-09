"""Regression test: recording duration is persisted and enriched for results & MCQ bounds."""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app.api.v1.routes import _enrich_job_payload
from app.models.job import update_job_results


def test_update_job_results_persists_duration() -> None:
    captured: list[dict] = []

    async def _fake_update_one(_filt, update, **_kwargs):
        captured.append(update)
        return MagicMock(modified_count=1)

    fake_col = MagicMock()
    fake_col.update_one = AsyncMock(side_effect=_fake_update_one)
    with patch("app.models.job.get_database", return_value={"jobs": fake_col}):
        asyncio.run(
            update_job_results(
                "job-dur-1",
                chapters=[],
                filler_timestamps=[],
                dead_air_timestamps=[],
                duration=185.138,
            )
        )

    assert captured
    assert captured[0]["$set"]["duration"] == 185.138


def test_enrich_job_payload_populates_missing_duration_from_transcript() -> None:
    job = {
        "job_id": "job-dur-2",
        "filename": "lecture.wav",
        "duration": None,
        "transcript": [
            {"start": 0.0, "end": 92.4, "text": "Part one."},
            {"start": 92.5, "end": 185.14, "text": "Part two."},
        ],
        "chapters": [
            {"chapter_id": "ch-0", "start": 0.0, "end": 185.14, "title": "All"},
        ],
    }
    enriched = _enrich_job_payload(dict(job))
    assert enriched["duration"] == 185.14
