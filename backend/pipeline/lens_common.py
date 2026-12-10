"""
EchoTag — Shared utilities for chapter-based lens map-reduce generation.

Handles:
  - Deterministic chapter_id assignment
  - Per-chapter transcript slicing (never sending 2-hour transcripts in one prompt)
  - Optional Cloud LLM calls (Gemini / OpenAI) with Pydantic validation & 1 retry
"""
from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any, TypeVar

import httpx
from app.core.config import settings
from pydantic import BaseModel, ValidationError

T = TypeVar("T", bound=BaseModel)

STOPWORDS = {
    "about", "above", "after", "again", "against", "almost", "alone", "along",
    "already", "also", "although", "always", "among", "another", "any", "around",
    "because", "been", "before", "being", "below", "between", "both", "could",
    "does", "doing", "done", "down", "during", "each", "either", "enough",
    "even", "every", "everything", "everyone", "first", "from", "further",
    "getting", "going", "good", "great", "have", "having", "here", "herself",
    "himself", "however", "into", "itself", "just", "know", "like", "literally",
    "make", "many", "more", "most", "much", "must", "myself", "need", "never",
    "only", "other", "others", "ours", "ourselves", "over", "really", "right",
    "said", "same", "should", "since", "some", "someone", "something", "such",
    "than", "that", "their", "theirs", "them", "themselves", "then", "there",
    "these", "they", "thing", "things", "think", "this", "those", "though",
    "through", "today", "together", "under", "until", "very", "want", "well",
    "were", "what", "when", "where", "which", "while", "with", "within",
    "without", "would", "your", "yours", "yourself", "hello", "welcome", "thanks",
    "thank", "basically", "actually", "exactly", "precisely", "episode",
}


def fmt_time(seconds: float) -> str:
    m = int(max(0.0, seconds) // 60)
    s = int(max(0.0, seconds) % 60)
    return f"{m:02d}:{s:02d}"


def fmt_youtube_time(seconds: float, force_hours: bool = False) -> str:
    total = int(max(0.0, seconds))
    h = total // 3600
    m = (total % 3600) // 60
    s = total % 60
    if h > 0 or force_hours:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def extract_salient_terms(text: str, limit: int = 10) -> list[str]:
    words = re.findall(r"\b[A-Za-z][A-Za-z0-9\-]{3,}\b", text or "")
    counts: Counter[str] = Counter()
    display_form: dict[str, str] = {}
    for w in words:
        low = w.lower()
        if low in STOPWORDS:
            continue
        counts[low] += 1
        if low not in display_form or (w[0].isupper() and not display_form[low][0].isupper()):
            display_form[low] = w
    return [display_form[k] for k, _ in counts.most_common(limit)]


def split_sentences_clean(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    return [p.strip() for p in parts if len(p.strip()) >= 15]


def get_recording_duration(job: dict[str, Any]) -> float:
    dur = float(job.get("duration") or 0.0)
    transcript = job.get("transcript") or []
    chapters = job.get("chapters") or []
    if not dur and transcript:
        dur = max(float(s.get("end") or s.get("start") or 0.0) for s in transcript)
    if not dur and chapters:
        dur = max(float(c.get("end") or c.get("end_time") or c.get("start") or 0.0) for c in chapters)
    return max(0.0, dur)


def ensure_chapter_ids(chapters: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return chapters with guaranteed stable `chapter_id`, `start`, and `end` keys."""
    normalized: list[dict[str, Any]] = []
    for idx, raw in enumerate(chapters):
        ch = dict(raw)
        if not ch.get("chapter_id"):
            ch["chapter_id"] = f"ch-{idx}"
        ch["start"] = float(ch.get("start") if ch.get("start") is not None else (ch.get("start_time") or 0.0))
        ch["end"] = float(ch.get("end") if ch.get("end") is not None else (ch.get("end_time") or ch["start"]))
        normalized.append(ch)
    return normalized


def effective_chapters(job: dict[str, Any]) -> list[dict[str, Any]]:
    """Return normalized chapters, synthesizing one fallback chapter if transcript exists without chapters."""
    chapters = job.get("chapters") or []
    if chapters:
        return ensure_chapter_ids(chapters)
    transcript = job.get("transcript") or []
    title = job.get("title") or (job.get("filename") or "Full Recording").rsplit(".", 1)[0]
    end_t = get_recording_duration(job)
    return [{
        "chapter_id": "ch-0",
        "start": 0.0,
        "end": end_t,
        "title": title,
        "summary": (job.get("summary") or "").strip(),
        "sentence_indices": list(range(len(transcript))),
    }]


def chapter_transcript_slice(
    chapter: dict[str, Any],
    transcript: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Extract only transcript segments belonging to a single chapter."""
    if not transcript:
        return []
    indices = chapter.get("sentence_indices") or []
    if indices:
        sliced = [transcript[i] for i in indices if 0 <= i < len(transcript)]
        if sliced:
            return sliced

    c_start = float(chapter.get("start") or chapter.get("start_time") or 0.0)
    c_end = float(chapter.get("end") or chapter.get("end_time") or c_start)
    matched = [
        seg for seg in transcript
        if c_start - 0.5 <= float(seg.get("start") or 0.0) <= max(c_end + 0.5, c_start + 1.0)
    ]
    return matched


def llm_provider_name() -> str:
    if settings.GEMINI_API_KEY:
        return "gemini"
    if settings.OPENAI_API_KEY:
        return "openai"
    return "local"


def call_cloud_llm(prompt: str) -> str | None:
    """Call Gemini or OpenAI synchronously when an API key is configured."""
    if settings.GEMINI_API_KEY:
        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
            )
            payload = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.25},
            }
            resp = httpx.post(url, json=payload, timeout=35.0)
            if resp.status_code == 200:
                data = resp.json()
                return data["candidates"][0]["content"]["parts"][0]["text"]
        except Exception as exc:  # noqa: BLE001
            print(f"[lens_common] Gemini call failed: {exc}")

    if settings.OPENAI_API_KEY:
        try:
            url = "https://api.openai.com/v1/chat/completions"
            headers = {"Authorization": f"Bearer {settings.OPENAI_API_KEY}"}
            payload = {
                "model": settings.OPENAI_MODEL,
                "messages": [
                    {
                        "role": "system",
                        "content": "You produce strict JSON only without emojis or markdown code fences.",
                    },
                    {"role": "user", "content": prompt},
                ],
                "response_format": {"type": "json_object"},
                "temperature": 0.25,
            }
            resp = httpx.post(url, json=payload, headers=headers, timeout=35.0)
            if resp.status_code == 200:
                data = resp.json()
                return data["choices"][0]["message"]["content"]
        except Exception as exc:  # noqa: BLE001
            print(f"[lens_common] OpenAI call failed: {exc}")

    return None


def call_llm_validated(
    prompt: str,
    model_cls: type[T],
    validation_context: dict[str, Any] | None = None,
) -> tuple[T | None, str]:
    """
    Call cloud LLM if configured, validate with `model_cls` using Pydantic.
    Retries ONCE on JSON or ValidationError before returning (None, 'local').
    """
    provider = llm_provider_name()
    if provider == "local":
        return None, "local"

    last_error = ""
    for attempt in range(2):
        attempt_prompt = prompt if attempt == 0 else (
            f"{prompt}\n\nIMPORTANT RETRY FIX: Previous output failed validation ({last_error}). "
            "Return strict valid JSON matching every constraint and timestamp bounds."
        )
        raw = call_cloud_llm(attempt_prompt)
        if not raw:
            continue
        cleaned = raw.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
        try:
            data = json.loads(cleaned)
            validated = model_cls.model_validate(data, context=validation_context or {})
            return validated, provider
        except (json.JSONDecodeError, ValidationError, TypeError, ValueError) as exc:
            last_error = str(exc)
            print(f"[lens_common] LLM validation attempt {attempt + 1} failed: {exc}")

    return None, "local"
