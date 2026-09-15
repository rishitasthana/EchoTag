"""
EchoTag — Stage 1b: Sentence-level splitting with timestamp interpolation.

Whisper segments are VAD-based (pause-driven), not sentence-based.
A single segment can contain multiple sentences, or cut a sentence mid-thought.
This module post-processes the raw Whisper segments:

  1. Runs nltk.sent_tokenize on each segment's text to find sentence boundaries.
  2. Proportionally interpolates timestamps within the segment based on character
     offsets (not a perfect model of speech rate, but far better than treating
     each Whisper segment as a single sentence for embedding purposes).
  3. Merges very short "sentences" (< MIN_WORDS words) with their neighbour to
     avoid embedding noise from fragments.

The output is a list of {start, end, text} dicts at sentence granularity.
This is what gets stored in MongoDB and fed to the segmentation stage.
"""
from __future__ import annotations

import re
from typing import Dict, List

import nltk

# Download the punkt tokenizer data on first import (cached after that).
try:
    nltk.data.find("tokenizers/punkt_tab")
except LookupError:
    nltk.download("punkt_tab", quiet=True)

# Minimum word count for a standalone sentence. Shorter fragments are merged.
MIN_WORDS = 4


def _interpolate_timestamps(
    seg_start: float, seg_end: float, full_text: str, sentences: List[str]
) -> List[Dict]:
    """
    Assign timestamps to sentences by proportional character-offset interpolation.

    Character offset is used as a proxy for time within the segment. This is
    imperfect (speech rate isn't constant) but significantly more accurate than
    treating the whole segment as one sentence.
    """
    duration = seg_end - seg_start
    total_chars = max(len(full_text), 1)
    results = []
    char_cursor = 0

    for i, sent in enumerate(sentences):
        # Find where this sentence starts in the full text (first occurrence
        # after the current cursor to handle repeated phrases).
        try:
            offset = full_text.index(sent, char_cursor)
        except ValueError:
            offset = char_cursor

        start = seg_start + (offset / total_chars) * duration
        end_offset = offset + len(sent)
        end = seg_start + (end_offset / total_chars) * duration

        # Clamp to segment bounds
        start = max(seg_start, min(start, seg_end))
        end = max(start, min(end, seg_end))

        results.append({
            "start": round(start, 3),
            "end": round(end, 3),
            "text": sent,
        })
        char_cursor = end_offset

    return results


def _merge_short(sentences: List[Dict]) -> List[Dict]:
    """Merge fragments shorter than MIN_WORDS words into the preceding sentence."""
    merged = []
    for sent in sentences:
        word_count = len(sent["text"].split())
        if merged and word_count < MIN_WORDS:
            # Extend the previous sentence
            prev = merged[-1]
            prev["end"] = sent["end"]
            prev["text"] = prev["text"].rstrip() + " " + sent["text"]
        else:
            merged.append(dict(sent))
    return merged


def split_into_sentences(segments: List[Dict]) -> List[Dict]:
    """
    Convert Whisper VAD segments into sentence-level entries with interpolated
    timestamps.

    Args:
        segments: List of {start, end, text} from transcription.py.

    Returns:
        List of {start, end, text} at sentence granularity.
        This list is persisted to MongoDB as the job's transcript.
    """
    all_sentences: List[Dict] = []

    for seg in segments:
        text = seg["text"].strip()
        if not text:
            continue

        sents = nltk.sent_tokenize(text)

        if len(sents) == 1:
            # No splitting needed — use segment timestamps directly.
            all_sentences.append({
                "start": seg["start"],
                "end": seg["end"],
                "text": text,
            })
        else:
            interpolated = _interpolate_timestamps(
                seg["start"], seg["end"], text, sents
            )
            all_sentences.extend(interpolated)

    result = _merge_short(all_sentences)
    print(f"[sentence_splitter] {len(segments)} Whisper segments → {len(result)} sentences.")
    return result
