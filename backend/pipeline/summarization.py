"""
EchoTag — Stage 3: Chapter title and summary generation.

Uses sshleifer/distilbart-cnn-12-6 for abstractive summarization.

CONTRACT (stable interface):
    summarize(text: str) -> {"title": str, "summary": str}

The model and the title-generation function are intentionally separate:
  - `_generate_summary(text)` → full 1-2 sentence summary
  - `_generate_title(summary)` → 5-8 word title derived from the summary

MVP KNOWN WEAKNESS (documented by design):
    Title generation currently uses extractive truncation of the summary text.
    This often produces awkward, mid-thought titles like "The professor begins
    by explaining how…". This is intentional for v1 to avoid adding a second
    model or inference pass.

    TO REPLACE: swap out `_generate_title()` with a headline model (e.g.
    google/flan-t5-small in text2text-generation mode, or an LLM API call)
    without touching any other part of the pipeline. The `summarize()` function
    contract must remain: takes str, returns {title, summary}.
"""
from __future__ import annotations

import re
from typing import Dict

from transformers import pipeline as hf_pipeline

# ── Module-level singleton ────────────────────────────────────────────────────
_summarizer = None


def _get_summarizer():
    global _summarizer
    if _summarizer is None:
        print("[summarization] Loading distilbart-cnn-12-6 …")
        _summarizer = hf_pipeline(
            "summarization",
            model="sshleifer/distilbart-cnn-12-6",
            device=-1,  # -1 = CPU
        )
        print("[summarization] Model loaded.")
    return _summarizer


# ── Internal functions (swappable independently) ───────────────────────────────

def _generate_summary(text: str) -> str:
    """
    Generate a 1-2 sentence abstractive summary of the chapter text.
    Uses distilbart-cnn-12-6.
    """
    summarizer = _get_summarizer()

    # Truncate input to avoid exceeding the model's 1024-token limit.
    # ~3 chars per token is a conservative estimate.
    max_chars = 3000
    if len(text) > max_chars:
        text = text[:max_chars]

    # Minimum output length guards against the model producing trivially short
    # summaries for very short chapters.
    min_len = min(30, max(10, len(text.split()) // 4))

    result = summarizer(
        text,
        max_length=120,
        min_length=min_len,
        do_sample=False,
        truncation=True,
    )
    return result[0]["summary_text"].strip()


def _generate_title(summary: str) -> str:
    """
    Derive a short, readable title from the summary.

    Uses the existing distilbart model with a very short max_length to force
    a concise headline-style output. Falls back to intelligent extraction if
    the model produces something unusable.

    This replaced the original extractive truncation (first ~8 words) which
    often produced awkward mid-thought titles.
    """
    if not summary.strip():
        return "Untitled Section"

    # ── Strategy 1: Re-summarize with tight length to force a headline ────
    try:
        summarizer = _get_summarizer()
        result = summarizer(
            summary,
            max_length=20,
            min_length=4,
            do_sample=False,
            truncation=True,
        )
        headline = result[0]["summary_text"].strip()

        # Clean up: remove trailing partial phrases
        headline = re.sub(r'\s+(and|or|but|the|a|an|in|of|to|is|are|was)\s*$',
                          '', headline, flags=re.IGNORECASE)
        headline = headline.rstrip(".,;:- ")

        # Validate: must have at least 2 real words
        if len(headline.split()) >= 2:
            # Capitalize first letter of each major word (title case)
            headline = headline[0].upper() + headline[1:]
            return headline
    except Exception:
        pass  # Fall through to extraction

    # ── Strategy 2: Smart extraction (improved from original) ─────────────
    # Extract key noun phrases rather than just truncating
    sentences = re.split(r'(?<=[.!?])\s+', summary.strip())
    first = sentences[0] if sentences else summary

    # Remove leading transition/filler phrases
    first = re.sub(
        r'^(the (speaker|author|professor|host|guest|presenter)\s+'
        r'(begins?|starts?|explains?|discusses?|talks?\s+about|describes?)\s+'
        r'(by\s+)?(how\s+|that\s+|the\s+)?)',
        '', first, flags=re.IGNORECASE
    ).strip()

    # Capitalize and truncate
    if first:
        first = first[0].upper() + first[1:]

    words = first.split()
    if len(words) <= 8:
        return first.rstrip(".")

    title = " ".join(words[:8])
    # Strip trailing stop words
    stop = {"and", "or", "but", "the", "a", "an", "in", "of", "to", "is", "are"}
    while title.split()[-1].lower() in stop and len(title.split()) > 3:
        title = " ".join(title.split()[:-1])
    return title.rstrip(",:;") + "…"


# ── Public contract ───────────────────────────────────────────────────────────

def summarize(text: str) -> Dict[str, str]:
    """
    Generate a title and one-sentence summary for a chapter.

    Args:
        text: Concatenated text of all sentences in the chapter.

    Returns:
        {"title": str, "summary": str}

    This function's signature is the stable contract for Stage 3.
    Both the summarization model and the title function can be swapped
    without changing this interface or any callers.
    """
    if not text.strip():
        return {"title": "Untitled Section", "summary": ""}

    summary = _generate_summary(text)
    title = _generate_title(summary)
    return {"title": title, "summary": summary}
