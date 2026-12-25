"""
EchoTag — Meeting Lens Generator.

Produces structured meeting intelligence per chapter (map-reduce):
  - decisions: key agreed choices with chapter_id, start, end, speaker
  - action_items: concrete follow-up tasks with owner and due_date if stated
  - follow_ups: open items or deferred questions requiring follow-up
  - meeting_minutes: structured written minutes per section

Works 100% locally/offline and optionally upgrades via Gemini/OpenAI with Pydantic validation + 1 retry.
"""
from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from pipeline.lens_common import (
    call_llm_validated,
    chapter_transcript_slice,
    effective_chapters,
    fmt_time,
    frame_untrusted_data,
    get_recording_duration,
    sanitize_untrusted_for_prompt,
)
from pipeline.lens_schemas import (
    ChapterMeetingBatchModel,
    MeetingActionItemModel,
    MeetingDecisionModel,
    MeetingFollowUpModel,
)

_DECISION_PATTERNS = re.compile(
    r"\b(decided|agreed|approved|confirmed|settled on|we will go with|let's use|consensus|finalized)\b",
    re.IGNORECASE,
)
_ACTION_PATTERNS = re.compile(
    r"\b(will\s+\w+|need to|action item|assigned to|please\s+\w+|take care of|implement|prepare|send|schedule|benchmark|finalize)\b",
    re.IGNORECASE,
)
_FOLLOW_UP_PATTERNS = re.compile(
    r"\b(follow up|revisit|next week|next sprint|next meeting|circle back|check back|pending|open question|\?)\b",
    re.IGNORECASE,
)
_DUE_DATE_PATTERNS = re.compile(
    r"\b(by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|eod|end of day|end of week|next week|"
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{4}-\d{2}-\d{2}))\b",
    re.IGNORECASE,
)


def _extract_due_date(text: str) -> str | None:
    m = _DUE_DATE_PATTERNS.search(text or "")
    return m.group(1).strip() if m else None


def _local_meeting_for_chapter(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    ch_idx: int,
) -> dict[str, Any]:
    cid = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or f"Agenda Topic {ch_idx + 1}").strip()
    ch_sum = (ch.get("summary") or "").strip()

    decisions: list[dict[str, Any]] = []
    action_items: list[dict[str, Any]] = []
    follow_ups: list[dict[str, Any]] = []

    for s_idx, seg in enumerate(ch_segments):
        txt = (seg.get("text") or "").strip()
        if not txt:
            continue
        s_start = float(seg.get("start") or c_start)
        s_end = float(seg.get("end") or c_end)
        speaker = seg.get("speaker") or "Speaker"

        if _DECISION_PATTERNS.search(txt):
            decisions.append(MeetingDecisionModel(
                id=f"dec-{cid}-{s_idx}",
                decision=txt,
                chapter_id=cid,
                start=s_start,
                end=s_end,
                speaker=speaker,
            ).model_dump())

        if _ACTION_PATTERNS.search(txt):
            action_items.append(MeetingActionItemModel(
                id=f"act-{cid}-{s_idx}",
                task=txt,
                owner=speaker,
                due_date=_extract_due_date(txt),
                completed=False,
                done=False,
                chapter_id=cid,
                start=s_start,
                end=s_end,
            ).model_dump())

        if _FOLLOW_UP_PATTERNS.search(txt):
            follow_ups.append(MeetingFollowUpModel(
                id=f"fu-{cid}-{s_idx}",
                topic=ch_title,
                details=txt,
                chapter_id=cid,
                start=s_start,
                end=s_end,
            ).model_dump())

    if not action_items and ch_sum:
        action_items.append(MeetingActionItemModel(
            id=f"act-{cid}-default",
            task=f"Review and confirm next steps for: {ch_title}",
            owner=(ch_segments[0].get("speaker") if ch_segments else None) or "Team",
            due_date=None,
            completed=False,
            done=False,
            chapter_id=cid,
            start=c_start,
            end=c_end,
        ).model_dump())

    minute_text = ch_sum or (" ".join(s.get("text", "").strip() for s in ch_segments[:3]) or ch_title)
    minute_entry = {
        "chapter_id": cid,
        "heading": ch_title,
        "time_range": f"{fmt_time(c_start)} - {fmt_time(c_end)}",
        "start": c_start,
        "end": c_end,
        "summary": minute_text,
    }
    return {
        "decisions": decisions[:4],
        "action_items": action_items[:5],
        "follow_ups": follow_ups[:4],
        "minute_entry": minute_entry,
    }


def _llm_meeting_for_chapter(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    max_duration: float,
    title: str,
) -> tuple[dict[str, Any] | None, str]:
    cid = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or "Agenda Item").strip()

    excerpt = "\n".join(
        f"[{fmt_time(float(s.get('start') or c_start))}] {s.get('speaker') or 'Speaker'}: {s.get('text', '')}"
        for s in ch_segments[:40]
    )[:4500]
    if not excerpt:
        return None, "local"

    safe_title = sanitize_untrusted_for_prompt(title, max_chars=200)
    safe_ch_title = sanitize_untrusted_for_prompt(ch_title, max_chars=200)
    framed_excerpt = frame_untrusted_data("meeting_transcript", excerpt, max_chars=4500)

    prompt = (
        f"Extract meeting intelligence for ONE agenda section of '{safe_title}'.\n"
        f"Chapter ID: {cid} | Topic: {safe_ch_title} | Window: {c_start}s to {c_end}s.\n"
        "Only extract due_date if explicitly mentioned, otherwise set due_date to null. No emojis.\n\n"
        f"{framed_excerpt}\n\n"
        "Return strict JSON:\n"
        "{\n"
        f'  "decisions": [{{"id": "dec-{cid}-0", "decision": "...", "chapter_id": "{cid}", "start": {c_start}, "end": {c_end}, "speaker": "Host"}}],\n'
        f'  "action_items": [{{"id": "act-{cid}-0", "task": "...", "owner": "Name", "due_date": null, "completed": false, "done": false, "chapter_id": "{cid}", "start": {c_start}, "end": {c_end}}}],\n'
        f'  "follow_ups": [{{"id": "fu-{cid}-0", "topic": "{safe_ch_title}", "details": "...", "chapter_id": "{cid}", "start": {c_start}, "end": {c_end}}}],\n'
        '  "minutes_paragraph": "Concise paragraph summarizing this agenda section."\n'
        "}"
    )

    validated, provider = call_llm_validated(
        prompt,
        ChapterMeetingBatchModel,
        validation_context={"max_duration": max_duration},
    )
    if validated is None:
        return None, "local"

    return {
        "decisions": [d.model_dump() for d in validated.decisions],
        "action_items": [a.model_dump() for a in validated.action_items],
        "follow_ups": [f.model_dump() for f in validated.follow_ups],
        "minute_entry": {
            "chapter_id": cid,
            "heading": ch_title,
            "time_range": f"{fmt_time(c_start)} - {fmt_time(c_end)}",
            "start": c_start,
            "end": c_end,
            "summary": validated.minutes_paragraph,
        },
    }, provider


def generate_meeting_lens(
    job: dict[str, Any],
    chapter_ids: list[str] | None = None,
    existing_items: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate the `meeting` lens envelope for decisions, action items, follow-ups & minutes."""
    title = job.get("title") or (job.get("filename") or "Meeting").rsplit(".", 1)[0]
    transcript = job.get("transcript") or []
    chapters = effective_chapters(job)
    max_duration = max(get_recording_duration(job), max((c["end"] for c in chapters), default=0.0))

    target_set = set(chapter_ids) if chapter_ids else None
    per_chap: dict[str, dict[str, Any]] = {}
    engines_used: set[str] = set()

    for idx, ch in enumerate(chapters):
        cid = ch["chapter_id"]
        if target_set is not None and cid not in target_set:
            continue
        ch_segments = chapter_transcript_slice(ch, transcript)
        llm_res, provider = _llm_meeting_for_chapter(ch, ch_segments, max_duration, title)
        if llm_res is not None:
            engines_used.add(provider)
            per_chap[cid] = llm_res
        else:
            engines_used.add("local")
            per_chap[cid] = _local_meeting_for_chapter(ch, ch_segments, idx)

    prior = existing_items or {}
    ordered_ids = [ch["chapter_id"] for ch in chapters]

    def _merge_key(prior_list: list[dict], field_name: str, is_single: bool = False) -> list[dict]:
        by_cid: dict[str, list[dict]] = {}
        if target_set is not None:
            for item in prior_list or []:
                cid = item.get("chapter_id")
                if cid and cid not in target_set:
                    by_cid.setdefault(cid, []).append(item)
        for cid, res in per_chap.items():
            by_cid[cid] = [res[field_name]] if is_single else res[field_name]
        out: list[dict] = []
        for cid in ordered_ids:
            out.extend(by_cid.get(cid, []))
        return out

    decisions = _merge_key(prior.get("decisions") or [], "decisions")
    # Preserve pre-existing job-level action_items if caller hasn't switched and meeting has none,
    # while ensuring generated action items carry chapter_id/start/end/due_date cleanly.
    action_items = _merge_key(prior.get("action_items") or [], "action_items")
    follow_ups = _merge_key(prior.get("follow_ups") or [], "follow_ups")
    minutes_sections = _merge_key(prior.get("meeting_minutes_sections") or [], "minute_entry", is_single=True)

    minutes_md_lines = [f"# Meeting Minutes: {title}", ""]
    for sec in minutes_sections:
        minutes_md_lines.append(f"## {sec['heading']} ({sec['time_range']})")
        minutes_md_lines.append(sec["summary"])
        minutes_md_lines.append("")

    generated_by = "gemini" if "gemini" in engines_used else ("openai" if "openai" in engines_used else "local")
    return {
        "generated_by": generated_by,
        "generated_at": datetime.now(UTC).isoformat(),
        "stale": False,
        "items": {
            "decisions": decisions,
            "action_items": action_items,
            "follow_ups": follow_ups,
            "meeting_minutes_sections": minutes_sections,
            "meeting_minutes": "\n".join(minutes_md_lines).strip(),
        },
    }
