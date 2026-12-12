"""
EchoTag — Per-chapter entity extraction and library index aggregation.

Optional upgrade: when `ENABLE_SPACY_NER=true` and `spacy` + `SPACY_MODEL`
(e.g. `en_core_web_sm`) are installed, lazy-imports spaCy cleanly. Otherwise
falls back transparently to deterministic regex extraction for dates, numbers,
people, organizations, and places so the app runs 100% offline.
"""
from __future__ import annotations

import re
from collections import defaultdict
from typing import Any

from app.core.config import settings

from pipeline.lens_common import chapter_transcript_slice, fmt_time

VALID_ENTITY_TYPES = ("person", "org", "place", "date", "number")

_SPACY_NLP = None
_SPACY_CHECKED = False
_SPACY_AVAILABLE = False

_SPACY_LABEL_MAP = {
    "PERSON": "person",
    "ORG": "org",
    "GPE": "place",
    "LOC": "place",
    "FAC": "place",
    "DATE": "date",
    "TIME": "date",
    "CARDINAL": "number",
    "ORDINAL": "number",
    "QUANTITY": "number",
    "PERCENT": "number",
    "MONEY": "number",
}

_DATE_RE = re.compile(
    r"\b(?:"
    r"(?:January|February|March|April|May|June|July|August|September|October|November|December|"
    r"Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}(?:,?\s+\d{4})?"
    r"|\d{4}-\d{2}-\d{2}"
    r"|Q[1-4]\s*\d{2,4}"
    r"|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)"
    r"|(?:19|20)\d{2}"
    r")\b"
)

_NUMBER_RE = re.compile(
    r"(?:\$\d+(?:[.,]\d+)?(?:\s?(?:million|billion|thousand|k|m|b))?"
    r"|\b\d+(?:\.\d+)?(?:\s?(?:%|percent|ms|millisecond|milliseconds|s|sec|seconds|min|minutes|h|hours|"
    r"khz|mhz|ghz|mb|gb|tb|x))\b)",
    re.IGNORECASE,
)

_PLACE_RE = re.compile(
    r"\b(?:in|at|from|to|near)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b"
)

_ORG_SUFFIX_RE = re.compile(
    r"\b([A-Z][A-Za-z0-9&\-]*(?:\s+[A-Z][A-Za-z0-9&\-]*){0,2}\s+"
    r"(?:Inc|Corp|LLC|Labs|Systems|University|Institute|Foundation|Studio|Team|Group|AI|Technologies))\b"
)

_ACRONYM_ORG_RE = re.compile(r"\b(?:ASR|CPU|GPU|NLP|API|LLM|SQL|WAV|INT8|CUDA|HTTP|DNS)\b")

_PERSON_RE = re.compile(
    r"\b((?:(?:Dr|Mr|Ms|Mrs|Prof|Doctor)\.?\s+)?[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b"
)

_NON_PERSON_FIRST_WORDS = {
    "adaptive", "audio", "chapter", "edge", "faster", "hello", "introduction",
    "large", "local", "meeting", "neural", "next", "overview", "podcast",
    "quarterly", "scaling", "semantic", "speech", "study", "texttiling",
    "thanks", "thank", "today", "transformer", "welcome", "whisper",
    "mini", "english", "multiple", "word", "action", "complete", "powerpoint",
}


def get_spacy_status() -> dict[str, Any]:
    """Return optional spaCy availability without crashing when missing."""
    global _SPACY_NLP, _SPACY_CHECKED, _SPACY_AVAILABLE
    if not settings.ENABLE_SPACY_NER:
        return {"enabled": False, "available": False, "engine": "regex"}

    if not _SPACY_CHECKED:
        _SPACY_CHECKED = True
        try:
            import spacy  # type: ignore

            _SPACY_NLP = spacy.load(settings.SPACY_MODEL)
            _SPACY_AVAILABLE = True
        except Exception as exc:  # noqa: BLE001
            print(f"[entities] Optional spaCy ({settings.SPACY_MODEL}) unavailable ({exc}); using regex fallback.")
            _SPACY_NLP = None
            _SPACY_AVAILABLE = False

    return {
        "enabled": True,
        "available": _SPACY_AVAILABLE,
        "engine": "spacy" if _SPACY_AVAILABLE else "regex",
    }


def get_spacy_nlp() -> tuple[Any, str]:
    """Return `(loaded_spacy_pipeline_or_None, engine_name)` respecting `ENABLE_SPACY_NER`."""
    info = get_spacy_status()
    return _SPACY_NLP, info["engine"]


def _extract_entities_from_text_regex(text: str) -> list[tuple[str, str]]:
    """Deterministic regex fallback returning `(entity_type, value)` tuples."""
    found: list[tuple[str, str]] = []
    if not text:
        return found

    for m in _DATE_RE.finditer(text):
        found.append(("date", m.group(0).strip()))

    for m in _NUMBER_RE.finditer(text):
        found.append(("number", m.group(0).strip()))

    for m in _ORG_SUFFIX_RE.finditer(text):
        val = m.group(1).strip()
        if len(val) >= 3:
            found.append(("org", val))

    for m in _ACRONYM_ORG_RE.finditer(text):
        found.append(("org", m.group(0).strip()))

    org_vals = {v.lower() for t, v in found if t == "org"}
    for m in _PLACE_RE.finditer(text):
        val = m.group(1).strip()
        first = val.split()[0].lower()
        if first not in _NON_PERSON_FIRST_WORDS and val.lower() not in org_vals:
            found.append(("place", val))

    place_vals = {v.lower() for t, v in found if t == "place"}
    for m in _PERSON_RE.finditer(text):
        val = m.group(1).strip()
        words = [w.rstrip(".").lower() for w in val.split()]
        if any(w in _NON_PERSON_FIRST_WORDS for w in words):
            continue
        if val.lower() in org_vals or val.lower() in place_vals:
            continue
        found.append(("person", val))

    return found


def _extract_entities_from_text(text: str) -> tuple[list[tuple[str, str]], str]:
    status = get_spacy_status()
    if status["available"] and _SPACY_NLP is not None:
        try:
            doc = _SPACY_NLP(text)
            ents: list[tuple[str, str]] = []
            for ent in doc.ents:
                mapped = _SPACY_LABEL_MAP.get(ent.label_)
                val = ent.text.strip()
                if mapped and val:
                    ents.append((mapped, val))
            if ents:
                return ents, "spacy"
        except Exception as exc:  # noqa: BLE001
            print(f"[entities] spaCy processing error ({exc}); using regex fallback.")

    return _extract_entities_from_text_regex(text), "regex"


def extract_chapter_entities(
    chapters: list[dict[str, Any]],
    transcript: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], str]:
    """
    Extract normalized entities (`person`, `org`, `place`, `date`, `number`) per chapter
    along with first occurrence timestamp and snippet. Returns `(updated_chapters, engine)`.
    """
    used_engine = "regex"
    updated: list[dict[str, Any]] = []

    for idx, ch in enumerate(chapters):
        item = dict(ch)
        if not item.get("chapter_id"):
            item["chapter_id"] = f"ch-{idx}"
        segs = chapter_transcript_slice(item, transcript)
        if not segs and (item.get("summary") or "").strip():
            segs = [{"start": float(item.get("start") or 0.0), "text": item["summary"]}]

        seen: set[tuple[str, str]] = set()
        ch_entities: list[dict[str, Any]] = []

        for seg in segs:
            seg_text = (seg.get("text") or "").strip()
            if not seg_text:
                continue
            seg_ts = round(float(seg.get("start") or item.get("start") or 0.0), 2)
            extracted, eng = _extract_entities_from_text(seg_text)
            if eng == "spacy":
                used_engine = "spacy"
            for etype, val in extracted:
                norm_key = (etype, val.lower())
                if norm_key in seen:
                    continue
                seen.add(norm_key)
                ch_entities.append({
                    "type": etype,
                    "value": val,
                    "timestamp": seg_ts,
                    "time_formatted": fmt_time(seg_ts),
                    "snippet": seg_text[:180],
                })

        item["entities"] = ch_entities
        updated.append(item)

    return updated, used_engine


def aggregate_library_entities(jobs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aggregate entity mention counts grouped by `(type, value)` across a user's recordings."""
    counts: dict[tuple[str, str], dict[str, Any]] = {}
    rec_sets: dict[tuple[str, str], set[str]] = defaultdict(set)

    for job in jobs:
        job_id = job.get("job_id") or ""
        for ch_idx, ch in enumerate(job.get("chapters") or []):
            ch_id = ch.get("chapter_id") or f"ch-{ch_idx}"
            entities = ch.get("entities")
            if entities is None:
                # Backfill on-the-fly for older jobs processed before Phase 6
                enriched_chs, _ = extract_chapter_entities([ch], job.get("transcript") or [])
                entities = enriched_chs[0].get("entities") or []
            for ent in entities:
                etype = (ent.get("type") or "").lower()
                val = (ent.get("value") or "").strip()
                if etype not in VALID_ENTITY_TYPES or not val:
                    continue
                key = (etype, val.lower())
                rec_sets[key].add(job_id)
                if key not in counts:
                    counts[key] = {
                        "type": etype,
                        "value": val,
                        "count": 0,
                        "recordings_count": 0,
                        "sample_job_id": job_id,
                        "sample_chapter_id": ch_id,
                        "sample_timestamp": float(ent.get("timestamp") or 0.0),
                    }
                counts[key]["count"] += 1
                counts[key]["recordings_count"] = len(rec_sets[key])

    grouped = sorted(counts.values(), key=lambda x: (-x["count"], x["type"], x["value"].lower()))
    return grouped


def find_entity_mentions(
    jobs: list[dict[str, Any]],
    entity_type: str,
    entity_value: str,
) -> list[dict[str, Any]]:
    """Return every mention matching `(entity_type, entity_value)` across `jobs`."""
    target_type = entity_type.strip().lower()
    target_val = entity_value.strip().lower()
    mentions: list[dict[str, Any]] = []

    for job in jobs:
        job_id = job.get("job_id") or ""
        rec_title = job.get("title") or (job.get("filename") or "Recording").rsplit(".", 1)[0]
        chapters = job.get("chapters") or []
        transcript = job.get("transcript") or []

        for ch_idx, ch in enumerate(chapters):
            ch_id = ch.get("chapter_id") or f"ch-{ch_idx}"
            ch_title = (ch.get("title") or "").strip() or f"Chapter {ch_idx + 1}"
            entities = ch.get("entities")
            if entities is None:
                enriched_chs, _ = extract_chapter_entities([ch], transcript)
                entities = enriched_chs[0].get("entities") or []
            for ent in entities:
                if (ent.get("type") or "").lower() == target_type and (ent.get("value") or "").strip().lower() == target_val:
                    ts = float(ent.get("timestamp") or ch.get("start") or 0.0)
                    mentions.append({
                        "job_id": job_id,
                        "recording_title": rec_title,
                        "chapter_id": ch_id,
                        "chapter_title": ch_title,
                        "timestamp": ts,
                        "time_formatted": ent.get("time_formatted") or fmt_time(ts),
                        "snippet": ent.get("snippet") or ch.get("summary") or ch_title,
                        "type": target_type,
                        "value": ent.get("value") or entity_value,
                    })

    mentions.sort(key=lambda m: (m["recording_title"].lower(), m["timestamp"]))
    return mentions
