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

import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

# ── Module-level singletons ───────────────────────────────────────────────────
_MODEL_NAME = "sshleifer/distilbart-cnn-12-6"
_tokenizer = None
_model = None


def _get_model():
    global _tokenizer, _model
    if _model is None:
        print("[summarization] Loading distilbart-cnn-12-6 …")
        try:
            _tokenizer = AutoTokenizer.from_pretrained(_MODEL_NAME, local_files_only=True)
            _model = AutoModelForSeq2SeqLM.from_pretrained(_MODEL_NAME, local_files_only=True)
        except OSError:
            _tokenizer = AutoTokenizer.from_pretrained(_MODEL_NAME)
            _model = AutoModelForSeq2SeqLM.from_pretrained(_MODEL_NAME)
        _model.eval()
        print("[summarization] Model loaded.")
    return _tokenizer, _model


def _run_model(
    text: str,
    max_new_tokens: int = 120,
    min_new_tokens: int = 10,
    num_beams: int = 2,
) -> str:
    """Tokenize, generate, and decode a summary string."""
    tokenizer, model = _get_model()
    inputs = tokenizer(
        text,
        return_tensors="pt",
        max_length=1024,
        truncation=True,
    )
    with torch.no_grad():
        ids = model.generate(
            **inputs,
            max_new_tokens=max_new_tokens,
            min_new_tokens=min_new_tokens,
            num_beams=num_beams,
            early_stopping=num_beams > 1,
        )
    text = tokenizer.decode(ids[0], skip_special_tokens=True).strip()
    return re.sub(r"\s+([.,;:!?])", r"\1", text)  # The model writes "word ." with a space


# ── Internal functions (swappable independently) ───────────────────────────────

def _extractive_fallback_summary(text: str) -> str:
    """Intelligent extractive fallback if HF transformer model fails or is offline."""
    sentences = re.split(r'(?<=[.!?])\s+', text.strip())
    if not sentences:
        return text[:200]
    summary = " ".join(sentences[:2]).strip()
    if len(summary) > 300:
        summary = summary[:297] + "..."
    return summary


def _generate_summary(text: str) -> str:
    """
    Generate a 1-2 sentence abstractive summary of the chapter text.
    Uses distilbart-cnn-12-6 with fallback to extractive summary if model is unavailable.
    """
    # Truncate input to avoid exceeding the model's 1024-token limit.
    max_chars = 3000
    if len(text) > max_chars:
        text = text[:max_chars]

    min_len = min(30, max(10, len(text.split()) // 4))

    try:
        return _run_model(text, max_new_tokens=120, min_new_tokens=min_len)
    except Exception as exc:  # noqa: BLE001
        print(f"[summarization] Transformer model unavailable ({exc}); using extractive summary fallback.")
        return _extractive_fallback_summary(text)


_MAX_TITLE_WORDS = 10
_WEAK_ENDINGS = {
    "a", "an", "the", "and", "or", "but", "in", "of", "to", "for", "with", "by", "on", "at", "from", "as", "into",
    "about", "is", "are", "was", "were", "be", "been", "has", "have", "had", "will", "would", "can", "could", "that",
    "which", "who", "when", "where", "if", "because", "their", "his", "her", "its", "your", "our", "this", "these",
}


def _tidy_title(text: str) -> str:
    """Keep the first sentence, at most ten words, without stopping in the middle of a phrase."""
    first = re.split(r"(?<=[.!?])\s+", text.strip())[0]
    words = first.split()
    if len(words) > _MAX_TITLE_WORDS:
        words = words[:_MAX_TITLE_WORDS]
        # Prefer to end at a comma, when enough comes before it to make sense.
        commas = [i for i, word in enumerate(words) if word[-1] in ",;:" and i >= 3]
        if commas:
            words = words[: commas[-1] + 1]
    while len(words) > 3 and words[-1].lower().strip(".,;:-") in _WEAK_ENDINGS:
        words.pop()
    return " ".join(words).rstrip(".,;:- ")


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
        headline = _run_model(summary, max_new_tokens=24, min_new_tokens=4, num_beams=1)

        headline = _tidy_title(headline)

        # Validate: must have at least 2 real words
        if len(headline.split()) >= 2:
            # Capitalize first letter of each major word (title case)
            headline = headline[0].upper() + headline[1:]
            return headline
    except Exception:  # noqa: BLE001, S110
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

def summarize(text: str) -> dict[str, str]:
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


_TOPIC_TAXONOMY = [
    ("Artificial Intelligence", ["ai", "artificial intelligence", "deep learning", "machine learning", "neural", "llm", "gpt"]),
    ("Engineering", ["engineering", "architecture", "code", "implementation", "software", "infrastructure", "devops"]),
    ("Product", ["product", "feature", "roadmap", "user", "ux", "customer", "launch"]),
    ("Research", ["research", "paper", "experiment", "study", "dataset", "accuracy", "benchmark"]),
    ("Systems", ["distributed", "system", "concurrency", "database", "cache", "server", "cluster", "latency"]),
    ("Leadership", ["team", "leadership", "management", "strategy", "hiring", "execution"]),
    ("Audio Intelligence", ["audio", "speech", "whisper", "sound", "acoustic", "transcription", "voice"]),
    ("Algorithms", ["algorithm", "complexity", "optimization", "sorting", "graph", "tree", "matrix"]),
    ("Design", ["design", "ui", "interface", "component", "visual", "layout"]),
    ("Security", ["security", "auth", "token", "encryption", "privacy", "vulnerability"]),
]


def extract_tags(text: str, top_k: int = 4) -> list[str]:
    """
    Extract 3-5 top AI Smart Tags from recording text.
    Combines domain ontology matching with keyword frequency analysis.
    """
    if not text.strip():
        return ["AI Smart Tags", "Podcasts"]

    lower = text.lower()
    matched_tags: list[str] = []

    for category, keywords in _TOPIC_TAXONOMY:
        for kw in keywords:
            pattern = rf"\b{re.escape(kw)}\b"
            if re.search(pattern, lower):
                matched_tags.append(category)
                break

    # If fewer than 3 matched from taxonomy, extract significant capitalized or frequent terms
    if len(matched_tags) < 3:
        stop_words = {
            "the", "and", "that", "this", "with", "from", "have", "they", "will", "what",
            "there", "when", "make", "about", "which", "would", "their", "could", "also",
            "into", "more", "then", "some", "them", "these", "time", "been", "only", "well",
            "like", "just", "know", "think", "going", "really", "right", "yeah", "okay",
        }
        words = re.findall(r"\b[A-Za-z]{4,}\b", text)
        freq: dict[str, int] = {}
        for w in words:
            wl = w.lower()
            if wl not in stop_words:
                cap = w.capitalize()
                freq[cap] = freq.get(cap, 0) + 1
        sorted_words = sorted(freq.items(), key=lambda x: x[1], reverse=True)
        for w, _ in sorted_words:
            if w not in matched_tags and len(matched_tags) < top_k:
                matched_tags.append(w)

    if not matched_tags:
        matched_tags = ["AI Smart Tags", "Audio Intelligence"]

    return matched_tags[:top_k]

