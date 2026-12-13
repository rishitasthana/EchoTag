"""
EchoTag — PII Redaction Pipeline (Phase 9).

Redacts emails, phone numbers, and person names from transcript/export/share views
without mutating original stored job records. Uses spaCy PERSON NER when installed
and enabled (`ENABLE_SPACY_NER`), with a safe deterministic fallback offline.
"""
from __future__ import annotations

import copy
import re
from collections import Counter
from typing import Any

from pipeline.entities import get_spacy_nlp

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

# Require explicit separator/prefix context or >= 7 digits so timestamps (01:23) and years (2026) are untouched.
_PHONE_RE = re.compile(
    r"(?<!\w)(?:"
    r"\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}"
    r"|\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}"
    r"|\b\d{3}-\d{4}\b"
    r")(?!\w)"
)

_TITLE_PERSON_RE = re.compile(
    r"\b(?:Mr|Mrs|Ms|Dr|Prof)\.\s+[A-Z][a-z]{1,24}(?:\s+[A-Z][a-z]{1,24})?\b"
)
_INTRO_PERSON_RE = re.compile(
    r"\b(my name is|this is|call me|i am|i'm|speaking with|joined by)\s+"
    r"([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)\b",
    re.IGNORECASE,
)

_GENERIC_SPEAKER_RE = re.compile(
    r"^(speaker\s*\d*|host|guest|moderator|presenter|team|overview|unknown|narrator)$",
    re.IGNORECASE,
)

_SKIP_RECURSIVE_KEYS = {
    "job_id",
    "user_id",
    "chapter_id",
    "id",
    "generated_by",
    "generated_at",
    "time_formatted",
    "thumbnail_path",
    "original_path",
    "highlight_path",
    "share_token",
    "language",
    "lens",
    "suggested_lens",
    "diarization_mode",
    "engine",
}


def redact_text(text: str) -> tuple[str, dict[str, int], str]:
    """
    Redact PII (`email`, `phone`, `person`) in a single string.
    Returns `(redacted_text, counts_dict, engine_used)`.
    """
    counts: Counter[str] = Counter()
    if not text:
        return text, {"email": 0, "phone": 0, "person": 0, "total": 0}, "regex"

    def _sub_email(_m: re.Match) -> str:
        counts["email"] += 1
        return "[REDACTED_EMAIL]"

    def _sub_phone(_m: re.Match) -> str:
        counts["phone"] += 1
        return "[REDACTED_PHONE]"

    out = _EMAIL_RE.sub(_sub_email, text)
    out = _PHONE_RE.sub(_sub_phone, out)

    nlp, engine_name = get_spacy_nlp()
    if nlp is not None:
        doc = nlp(out)
        spans = [
            (ent.start_char, ent.end_char)
            for ent in doc.ents
            if ent.label_ == "PERSON" and not _GENERIC_SPEAKER_RE.match(ent.text.strip())
        ]
        for start, end in reversed(spans):
            counts["person"] += 1
            out = f"{out[:start]}[REDACTED_PERSON]{out[end:]}"
    else:
        def _sub_title(_m: re.Match) -> str:
            counts["person"] += 1
            return "[REDACTED_PERSON]"

        def _sub_intro(m: re.Match) -> str:
            candidate = m.group(2).strip()
            if _GENERIC_SPEAKER_RE.match(candidate) or len(candidate) < 2:
                return m.group(0)
            # Only treat capitalized proper-noun introductions as person names
            if not candidate[0].isupper():
                return m.group(0)
            counts["person"] += 1
            return f"{m.group(1)} [REDACTED_PERSON]"

        out = _TITLE_PERSON_RE.sub(_sub_title, out)
        out = _INTRO_PERSON_RE.sub(_sub_intro, out)

    result_counts = {
        "email": int(counts["email"]),
        "phone": int(counts["phone"]),
        "person": int(counts["person"]),
        "total": int(counts["email"] + counts["phone"] + counts["person"]),
    }
    return out, result_counts, engine_name


def _redact_nested_value(value: Any, totals: Counter[str], parent_key: str = "") -> Any:
    if parent_key in _SKIP_RECURSIVE_KEYS:
        return value
    if isinstance(value, str):
        redacted, cnt, _eng = redact_text(value)
        totals.update(cnt)
        return redacted
    if isinstance(value, list):
        return [_redact_nested_value(item, totals, parent_key=parent_key) for item in value]
    if isinstance(value, dict):
        return {
            k: _redact_nested_value(v, totals, parent_key=str(k))
            for k, v in value.items()
        }
    return value


def redact_job_payload(job: dict) -> dict:
    """
    Produce a deep-copied redacted view of `job` across transcript, chapters, summaries,
    action items, study guides, and lens outputs without modifying the original `job` dict.
    """
    redacted = copy.deepcopy(job)
    totals: Counter[str] = Counter()
    _nlp, engine_name = get_spacy_nlp()

    # Map non-generic speaker names to anonymized Speaker aliases consistently
    speaker_alias_map: dict[str, str] = {}
    alias_counter = 1

    def _alias_speaker(raw_speaker: str | None) -> str | None:
        nonlocal alias_counter
        if not raw_speaker:
            return raw_speaker
        clean = str(raw_speaker).strip()
        if not clean or _GENERIC_SPEAKER_RE.match(clean):
            return raw_speaker
        if clean not in speaker_alias_map:
            speaker_alias_map[clean] = f"Speaker {alias_counter} (Redacted)"
            alias_counter += 1
            totals["person"] += 1
        return speaker_alias_map[clean]

    for field in ("title", "summary"):
        if isinstance(redacted.get(field), str) and redacted[field]:
            redacted[field] = _redact_nested_value(redacted[field], totals, parent_key=field)

    for seg in redacted.get("transcript") or []:
        if isinstance(seg, dict):
            if isinstance(seg.get("text"), str):
                seg["text"] = _redact_nested_value(seg["text"], totals, parent_key="text")
            if isinstance(seg.get("speaker"), str):
                seg["speaker"] = _alias_speaker(seg["speaker"])

    for ch in redacted.get("chapters") or []:
        if isinstance(ch, dict):
            for cfield in ("title", "summary"):
                if isinstance(ch.get(cfield), str):
                    ch[cfield] = _redact_nested_value(ch[cfield], totals, parent_key=cfield)

    for item in redacted.get("action_items") or []:
        if isinstance(item, dict):
            if isinstance(item.get("task"), str):
                item["task"] = _redact_nested_value(item["task"], totals, parent_key="task")
            if isinstance(item.get("owner"), str):
                item["owner"] = _alias_speaker(item["owner"])

    if isinstance(redacted.get("study_guide"), dict) and redacted["study_guide"]:
        redacted["study_guide"] = _redact_nested_value(redacted["study_guide"], totals)

    if isinstance(redacted.get("lens_outputs"), dict) and redacted["lens_outputs"]:
        redacted["lens_outputs"] = _redact_nested_value(redacted["lens_outputs"], totals)

    if isinstance(redacted.get("summary_variants"), dict) and redacted["summary_variants"]:
        redacted["summary_variants"] = _redact_nested_value(redacted["summary_variants"], totals)

    redacted["pii_redaction"] = {
        "enabled": True,
        "engine": engine_name,
        "counts": {
            "email": int(totals["email"]),
            "phone": int(totals["phone"]),
            "person": int(totals["person"]),
            "total": int(totals["email"] + totals["phone"] + totals["person"]),
        },
    }
    return redacted
