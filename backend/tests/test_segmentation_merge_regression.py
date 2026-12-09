"""Regression test: _merge_short_chapters handles all-short chapters without IndexError."""
from __future__ import annotations

from pipeline.segmentation import _merge_short_chapters


def test_merge_short_chapters_all_short_two_or_three_does_not_crash() -> None:
    sentences = [
        {"start": 0.0, "end": 3.0, "text": "Namaste!"},
        {"start": 3.0, "end": 6.0, "text": "First short clip."},
        {"start": 6.0, "end": 8.4, "text": "Second short clip."},
    ]
    two_short = [
        {"start": 0.0, "end": 3.0, "title": "", "summary": "", "sentence_indices": [0], "text": "Namaste!"},
        {"start": 3.0, "end": 8.4, "title": "", "summary": "", "sentence_indices": [1, 2], "text": "First short clip. Second short clip."},
    ]
    merged_two = _merge_short_chapters(two_short, sentences, min_duration=10)
    assert len(merged_two) == 1
    assert merged_two[0]["start"] == 0.0
    assert merged_two[0]["end"] == 8.4
    assert merged_two[0]["sentence_indices"] == [0, 1, 2]

    three_short = [
        {"start": 0.0, "end": 2.5, "title": "", "summary": "", "sentence_indices": [0], "text": "A"},
        {"start": 2.5, "end": 5.5, "title": "", "summary": "", "sentence_indices": [1], "text": "B"},
        {"start": 5.5, "end": 8.4, "title": "", "summary": "", "sentence_indices": [2], "text": "C"},
    ]
    merged_three = _merge_short_chapters(three_short, sentences, min_duration=10)
    assert len(merged_three) == 1
    assert merged_three[0]["sentence_indices"] == [0, 1, 2]


def test_merge_short_trailing_chapter_merges_backward() -> None:
    sentences = [
        {"start": 0.0, "end": 25.0, "text": "Long opening."},
        {"start": 25.0, "end": 28.0, "text": "Short tail."},
    ]
    chapters = [
        {"start": 0.0, "end": 25.0, "title": "", "summary": "", "sentence_indices": [0], "text": "Long opening."},
        {"start": 25.0, "end": 28.0, "title": "", "summary": "", "sentence_indices": [1], "text": "Short tail."},
    ]
    merged = _merge_short_chapters(chapters, sentences, min_duration=10)
    assert len(merged) == 1
    assert merged[0]["end"] == 28.0
    assert merged[0]["sentence_indices"] == [0, 1]
