"""
EchoTag — Stage 4a: Filler word detection.

Uses word-level timestamps from faster-whisper (passed IN-MEMORY from
transcription.py — NOT read from MongoDB) to identify filler words and
return their precise start timestamps.

IMPORTANT: This function receives the `words` list that transcription.py
returns alongside the segments. It is called in the same Celery task
invocation immediately after transcription, so word-level precision is
preserved. Word data itself is NOT persisted to MongoDB (too verbose);
only the extracted filler timestamps are stored.

No ML model is used here — simple regex matching is sufficient and faster.
"""
from __future__ import annotations

import re
from typing import Dict, List

# Filler word patterns (case-insensitive)
# The pattern intentionally uses word boundaries to avoid matching:
#   "likely" → triggers on "like" ✗
#   "uh-huh" → separate entry ✓
_FILLER_PATTERN = re.compile(
    r"^(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)$",
    re.IGNORECASE,
)


def detect_fillers(words: List[Dict]) -> List[float]:
    """
    Identify filler words in the word-level transcript and return their
    start timestamps.

    Args:
        words: List of {start: float, end: float, word: str}
               This is the in-memory word list from transcription.py.
               Do NOT pass the MongoDB transcript (segment-level only, imprecise).

    Returns:
        List of start timestamps (float, seconds) for each filler word found.
    """
    filler_timestamps: List[float] = []

    for w in words:
        word_clean = w["word"].strip().strip(".,!?;:-")
        if _FILLER_PATTERN.match(word_clean):
            filler_timestamps.append(round(w["start"], 3))

    print(f"[filler_detection] {len(filler_timestamps)} filler words detected.")
    return filler_timestamps
