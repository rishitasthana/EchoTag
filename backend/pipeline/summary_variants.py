"""
EchoTag — Controllable summary length (TL;DR, 5 bullets, detailed) and translation variants.
"""
from __future__ import annotations

from typing import Any, Literal

from pipeline.lens_common import (
    call_cloud_llm,
    effective_chapters,
    fmt_time,
    split_sentences_clean,
)

SummaryLength = Literal["tldr", "bullets", "detailed"]

_LANG_LABELS = {
    "en": "English",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "hi": "Hindi",
    "ja": "Japanese",
    "pt": "Portuguese",
    "zh": "Chinese",
}


def _local_summary_variant(job: dict[str, Any], length: SummaryLength) -> tuple[str, list[str]]:
    chapters = effective_chapters(job)
    transcript = job.get("transcript") or []
    base_summary = (job.get("summary") or "").strip()

    if not base_summary:
        if chapters and chapters[0].get("summary"):
            base_summary = str(chapters[0]["summary"]).strip()
        elif transcript:
            base_summary = " ".join((s.get("text") or "").strip() for s in transcript[:2]).strip()
        else:
            base_summary = "No transcript text available for summarization."

    if length == "tldr":
        sents = split_sentences_clean(base_summary)
        if not sents and chapters:
            sents = [f"{chapters[0].get('title', 'Overview')}: {base_summary}"]
        tldr = " ".join(sents[:2]).strip() or base_summary
        return tldr, []

    if length == "bullets":
        bullets: list[str] = []
        for idx, ch in enumerate(chapters):
            ch_title = (ch.get("title") or f"Section {idx + 1}").strip()
            ch_sum = (ch.get("summary") or "").strip()
            ts = fmt_time(float(ch.get("start") or 0.0))
            if ch_sum:
                bullets.append(f"[{ts}] {ch_title}: {ch_sum}")
            else:
                bullets.append(f"[{ts}] {ch_title}")
            if len(bullets) >= 5:
                break
        if len(bullets) < 5:
            for seg in transcript:
                txt = (seg.get("text") or "").strip()
                if len(txt) > 20:
                    ts = fmt_time(float(seg.get("start") or 0.0))
                    candidate = f"[{ts}] {txt}"
                    if candidate not in bullets:
                        bullets.append(candidate)
                if len(bullets) >= 5:
                    break
        summary_text = "\n".join(f"- {b}" for b in bullets[:5])
        return summary_text, bullets[:5]

    # detailed
    sections: list[str] = [base_summary]
    for idx, ch in enumerate(chapters, 1):
        ch_title = (ch.get("title") or f"Chapter {idx}").strip()
        ts = fmt_time(float(ch.get("start") or 0.0))
        ch_sum = (ch.get("summary") or "").strip()
        if ch_sum:
            sections.append(f"{idx}. {ch_title} ({ts}): {ch_sum}")
    detailed_text = "\n\n".join(sections)
    return detailed_text, []


def generate_summary_variant(
    job: dict[str, Any],
    length: SummaryLength = "tldr",
    lang: str = "en",
) -> dict[str, Any]:
    """Generate (or translate via configured LLM when present) a length-controlled summary."""
    norm_lang = (lang or "en").strip().lower() or "en"
    source_lang = (job.get("language") or "en").strip().lower()
    summary_text, bullets = _local_summary_variant(job, length)
    generated_by = "local"
    translated = False

    if norm_lang != source_lang:
        lang_name = _LANG_LABELS.get(norm_lang, norm_lang.upper())
        prompt = (
            f"Translate the following {length} recording summary accurately into {lang_name}. "
            'Return strict JSON only: {"summary": "...", "bullets": ["..."]}.\n\n'
            f"SUMMARY:\n{summary_text}"
        )
        raw = call_cloud_llm(prompt)
        if raw:
            import json
            import re

            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.DOTALL).strip()
            try:
                parsed = json.loads(cleaned)
                if isinstance(parsed.get("summary"), str) and parsed["summary"].strip():
                    summary_text = parsed["summary"].strip()
                    if isinstance(parsed.get("bullets"), list) and parsed["bullets"]:
                        bullets = [str(b) for b in parsed["bullets"][:5]]
                    generated_by = "llm"
                    translated = True
            except (json.JSONDecodeError, ValueError, TypeError):
                pass

    return {
        "length": length,
        "lang": norm_lang,
        "summary": summary_text,
        "bullets": bullets,
        "generated_by": generated_by,
        "translated": translated,
    }
