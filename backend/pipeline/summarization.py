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
    Derive a short title from the summary.

    MVP IMPLEMENTATION (extractive — known weakness):
    Extracts the first complete sentence from the summary and truncates to
    ~8 words. This is fast and requires no additional model, but the results
    can be awkward for summaries that start with transition phrases.

    REPLACEMENT POINT: Replace the body of this function with a call to a
    headline model or LLM. The signature and caller are unchanged.
    """
    # Take the first sentence of the summary
    sentences = re.split(r'(?<=[.!?])\s+', summary.strip())
    first_sentence = sentences[0] if sentences else summary

    words = first_sentence.split()
    if len(words) <= 8:
        title = first_sentence
    else:
        # Truncate cleanly at 8 words, avoid ending mid-conjunction
        title = " ".join(words[:8])
        # Strip trailing stop words that sound awkward at sentence end
        trailing_stop = {"and", "or", "but", "the", "a", "an", "in", "of", "to"}
        while title.split()[-1].lower() in trailing_stop and len(title.split()) > 3:
            title = " ".join(title.split()[:-1])
        title = title.rstrip(",:;") + "…"

    return title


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
