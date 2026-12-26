"""
EchoTag — Content-Type Heuristic, Overview Lens Builder & Unified Lens Dispatcher.

Infers `suggested_lens` ("overview" | "study" | "meeting" | "podcast") cleanly from
speaker count, question density, action/decision phrasing, educational cues, and duration.
"""
from __future__ import annotations

import re
import textwrap
from datetime import UTC, datetime
from typing import Any

from pipeline.lens_common import effective_chapters, get_recording_duration, spread
from pipeline.meeting_generator import generate_meeting_lens
from pipeline.podcast_generator import generate_podcast_lens
from pipeline.study_generator import generate_study_lens

_MEETING_CUES = re.compile(
    r"\b(action item|follow up|deadline|decided|agreed|sprint|blocker|roadmap|deliverable|eta|stakeholder|owner|q[1-4]|agenda)\b",
    re.IGNORECASE,
)
_STUDY_CUES = re.compile(
    r"\b(lecture|chapter|algorithm|definition|theorem|equation|for example|concept|architecture|neural|hypothesis|learn|course|exam)\b",
    re.IGNORECASE,
)
_PODCAST_CUES = re.compile(
    r"\b(podcast|episode|listeners|welcome back|guest|host|subscribe|show notes|interview)\b",
    re.IGNORECASE,
)


def infer_suggested_lens(
    transcript: list[dict[str, Any]],
    chapters: list[dict[str, Any]],
    duration: float = 0.0,
    speaker_count: int | None = None,
) -> str:
    """
    Lightweight heuristic to recommend the best default viewing lens after processing.
    Returns one of: 'overview', 'study', 'meeting', 'podcast'.
    """
    if not transcript and not chapters:
        return "overview"

    texts = [str(s.get("text") or "") for s in transcript]
    joined = " ".join(texts)
    if not speaker_count:
        distinct = {s.get("speaker") for s in transcript if s.get("speaker")}
        speaker_count = len(distinct) or 1

    question_count = sum(1 for t in texts if "?" in t)
    question_density = question_count / max(1, len(texts))

    meeting_hits = len(_MEETING_CUES.findall(joined))
    study_hits = len(_STUDY_CUES.findall(joined))
    podcast_hits = len(_PODCAST_CUES.findall(joined))

    scores = {
        "meeting": meeting_hits * 2 + (2 if speaker_count >= 2 and question_density > 0.1 else 0),
        "podcast": podcast_hits * 3 + (2 if duration >= 1200 and speaker_count >= 2 else 0) + (1 if question_density >= 0.15 else 0),
        "study": study_hits * 2 + (2 if len(chapters) >= 3 and speaker_count <= 2 else 0),
    }

    best_lens, best_score = max(scores.items(), key=lambda kv: kv[1])
    if best_score < 2:
        return "overview"
    return best_lens


def build_overview_lens(job: dict[str, Any]) -> dict[str, Any]:
    """Construct the structured `overview` lens envelope from existing job summary/chapters."""
    chapters = effective_chapters(job)
    summary = (job.get("summary") or "").strip()
    if not summary and chapters:
        parts = [c["summary"].strip() for c in chapters if (c.get("summary") or "").strip()]
        summary = textwrap.shorten(" ".join(spread(parts, 4)), 900, placeholder="…")
    if not summary:
        title = job.get("title") or (job.get("filename") or "Recording").rsplit(".", 1)[0]
        summary = f"Transcript and chapter overview for {title}."

    return {
        "generated_by": "local",
        "generated_at": datetime.now(UTC).isoformat(),
        "stale": False,
        "items": {
            "summary": summary,
            "chapters": chapters,
            "tags": job.get("tags") or [],
            "action_items": job.get("action_items") or [],
            "duration": get_recording_duration(job),
        },
    }


def generate_lens_output(
    job: dict[str, Any],
    lens: str,
    chapter_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Dispatch lens generation for overview | study | meeting | podcast."""
    existing_lens = (job.get("lens_outputs") or {}).get(lens) or {}
    existing_items = existing_lens.get("items") or {}

    if lens == "overview":
        return build_overview_lens(job)
    if lens == "study":
        if not existing_items and isinstance(job.get("study_guide"), dict):
            existing_items = job["study_guide"]
        return generate_study_lens(job, chapter_ids=chapter_ids, existing_items=existing_items)
    if lens == "meeting":
        return generate_meeting_lens(job, chapter_ids=chapter_ids, existing_items=existing_items)
    if lens == "podcast":
        return generate_podcast_lens(job, chapter_ids=chapter_ids, existing_items=existing_items)

    raise ValueError(f"Unsupported lens '{lens}'. Expected overview, study, meeting, or podcast.")
