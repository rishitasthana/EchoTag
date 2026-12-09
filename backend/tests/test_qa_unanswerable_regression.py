"""Regression test: Ask AI refuses unanswerable questions instead of matching stopwords."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import numpy as np
from pipeline.qa_engine import ask_recording


def test_ask_recording_refuses_unanswerable_with_stopword_overlap() -> None:
    transcript = [
        {
            "start": 0.0,
            "end": 12.0,
            "speaker": "Host",
            "text": "Inside leaf cells, chloroplasts convert sunlight for photosynthesis of glucose.",
        },
        {
            "start": 12.0,
            "end": 25.0,
            "speaker": "Host",
            "text": "Endurance runners preparing for a marathon use pacing strategies to prevent fatigue.",
        },
        {
            "start": 25.0,
            "end": 38.0,
            "speaker": "Host",
            "text": "Double-entry bookkeeping and bills of exchange emerged in Italian trading republics.",
        },
    ]

    # Simulate low semantic similarity (< 0.22) for off-topic questions.
    fake_model = MagicMock()
    fake_model.encode.side_effect = [
        np.array([1.0, 0.0], dtype=np.float32),
        np.array([[0.0, 1.0], [0.0, 1.0], [0.0, 1.0]], dtype=np.float32),
    ] * 3

    unanswerable = [
        "What recipe did Chef Gordon use for French croissants?",
        "Who won the 1912 underwater chess olympiad?",
        "What was the final score of the Mars colony basketball championship?",
    ]
    with patch("pipeline.qa_engine.get_qa_model", return_value=fake_model):
        for q in unanswerable:
            res = ask_recording(q, transcript)
            assert res["citations"] == [], f"Should not invent citations for: {q}"
            assert res["confidence"] < 0.3
            ans_low = res["answer"].lower()
            assert any(
                phrase in ans_low
                for phrase in ("cannot find", "could not find", "not mentioned", "no relevant", "no information")
            ), f"Expected explicit refusal wording, got: {res['answer']}"
