"""Regression tests: offline-first cached HF model loading and non-blocking chapter edits."""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app.api.v1 import routes as routes_mod
from app.api.v1.schemas import UpdateChaptersRequest
from pipeline import segmentation, summarization


def test_summarization_get_model_tries_local_files_only_first() -> None:
    summarization._tokenizer = None
    summarization._model = None
    tok_calls: list[dict] = []
    mdl_calls: list[dict] = []

    def _fake_tok(_name: str, **kwargs):
        tok_calls.append(kwargs)
        return MagicMock()

    def _fake_mdl(_name: str, **kwargs):
        mdl_calls.append(kwargs)
        m = MagicMock()
        m.eval = MagicMock()
        return m

    with (
        patch("pipeline.summarization.AutoTokenizer.from_pretrained", side_effect=_fake_tok),
        patch("pipeline.summarization.AutoModelForSeq2SeqLM.from_pretrained", side_effect=_fake_mdl),
    ):
        summarization._get_model()

    assert tok_calls and tok_calls[0].get("local_files_only") is True
    assert mdl_calls and mdl_calls[0].get("local_files_only") is True
    summarization._tokenizer = None
    summarization._model = None


def test_segmentation_get_model_tries_local_files_only_first() -> None:
    segmentation._embed_model = None
    calls: list[dict] = []

    def _fake_st(_name: str, **kwargs):
        calls.append(kwargs)
        return MagicMock()

    with patch("pipeline.segmentation.SentenceTransformer", side_effect=_fake_st):
        segmentation._get_model()

    assert calls and calls[0].get("local_files_only") is True
    segmentation._embed_model = None


def test_chapter_edit_offloads_cpu_work_via_to_thread() -> None:
    job_doc = {
        "job_id": "job-async-edit",
        "user_id": "u1",
        "duration": 20.0,
        "chapters": [
            {"chapter_id": "ch-0", "start": 0.0, "end": 10.0, "title": "A", "summary": "First", "sentence_indices": [0]},
            {"chapter_id": "ch-1", "start": 10.0, "end": 20.0, "title": "B", "summary": "Second", "sentence_indices": [1]},
        ],
        "transcript": [
            {"start": 0.0, "end": 10.0, "text": "Sentence one."},
            {"start": 10.0, "end": 20.0, "text": "Sentence two."},
        ],
        "lens_outputs": {},
    }
    offloaded_funcs: list[str] = []
    real_to_thread = asyncio.to_thread

    async def _spy_to_thread(fn, /, *args, **kwargs):
        offloaded_funcs.append(getattr(fn, "__name__", str(fn)))
        return await real_to_thread(fn, *args, **kwargs)

    payload = UpdateChaptersRequest(action="rename", chapter_id="ch-0", title="Renamed A")
    with (
        patch("app.api.v1.routes.get_job", new=AsyncMock(return_value=job_doc)),
        patch("app.api.v1.routes.update_job_chapters_and_lenses", new=AsyncMock()),
        patch("app.api.v1.routes.asyncio.to_thread", side_effect=_spy_to_thread),
    ):
        res = asyncio.run(
            routes_mod._apply_and_persist_chapter_edit("job-async-edit", payload, {"user_id": "u1"})
        )

    assert res["status"] == "ok"
    assert "apply_chapter_edit" in offloaded_funcs


def test_summarization_uses_fast_beam_settings_for_cpu_responsiveness() -> None:
    beam_calls: list[int] = []

    def _fake_run_model(_text: str, max_new_tokens: int = 120, min_new_tokens: int = 10, num_beams: int = 2) -> str:
        beam_calls.append(num_beams)
        return "Concise summary output for testing."

    with patch("pipeline.summarization._run_model", side_effect=_fake_run_model):
        res = summarization.summarize("This is a moderately long test transcript discussing caching and CPU decoding.")

    assert res["summary"]
    assert res["title"]
    assert beam_calls == [2, 1]
