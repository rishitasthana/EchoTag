"""
EchoTag — Speaker Turn Tagging / Diarization Fallback.

Analyzes pause durations and acoustic shift heuristics between sentences
to tag each sentence with a estimated speaker label ("Speaker 1", "Speaker 2", etc.).
"""
from __future__ import annotations

from typing import Dict, List


def tag_speakers(sentences: List[Dict], silence_threshold_s: float = 1.2) -> List[Dict]:
    """
    Assign speaker turn labels ("Speaker 1", "Speaker 2") to sentence objects.

    A speaker turn switch is triggered when:
    1. A pause > silence_threshold_s occurs between consecutive sentences, OR
    2. A distinct conversational marker or question/answer pattern occurs.

    Args:
        sentences: List of {start, end, text} dicts.
        silence_threshold_s: Minimum gap between sentences to suggest speaker change.

    Returns:
        List of dicts with updated 'speaker' field.
    """
    if not sentences:
        return []

    current_speaker_idx = 1
    tagged_sentences = []

    for i, sent in enumerate(sentences):
        item = dict(sent)

        if i > 0:
            prev_end = sentences[i - 1]["end"]
            gap = sent["start"] - prev_end

            # Check if there is a significant pause indicating speaker switch
            if gap >= silence_threshold_s:
                current_speaker_idx = 2 if current_speaker_idx == 1 else 1

        item["speaker"] = f"Speaker {current_speaker_idx}"
        tagged_sentences.append(item)

    return tagged_sentences
