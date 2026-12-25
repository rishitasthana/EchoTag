"""
EchoTag — Podcast Lens Generator.

Produces podcast-ready publishing outputs per chapter (map-reduce):
  - show_notes: concise, structured episode summary & highlights
  - chapter_list: YouTube-style timestamps formatted strictly as "00:00 Title"
  - quotable_moments: strictly verbatim transcript quotes verified by substring match
    (any unverified / hallucinated quote is dropped automatically).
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
    fmt_youtube_time,
    frame_untrusted_data,
    get_recording_duration,
    sanitize_untrusted_for_prompt,
)
from pipeline.lens_schemas import ChapterPodcastBatchModel, PodcastQuoteModel


def _normalize_for_match(text: str) -> str:
    """Normalize whitespace and casing for strict verbatim substring verification."""
    return re.sub(r"\s+", " ", (text or "").strip()).lower()


def verify_verbatim_quote(
    quote: str,
    transcript: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """
    Verify that `quote` appears verbatim (ignoring excess whitespace/case) inside the transcript.
    Returns matching segment metadata `{start, end, speaker}` or None if verification fails.
    """
    needle = _normalize_for_match(quote)
    if len(needle) < 12:
        return None

    for seg in transcript:
        haystack = _normalize_for_match(seg.get("text", ""))
        if needle in haystack:
            return {
                "start": float(seg.get("start") or 0.0),
                "end": float(seg.get("end") or seg.get("start") or 0.0),
                "speaker": seg.get("speaker") or "Host",
            }

    # Check consecutive pair boundary in case a quote spans two adjacent segments
    for idx in range(len(transcript) - 1):
        combined = _normalize_for_match(
            f"{transcript[idx].get('text', '')} {transcript[idx + 1].get('text', '')}"
        )
        if needle in combined:
            return {
                "start": float(transcript[idx].get("start") or 0.0),
                "end": float(transcript[idx + 1].get("end") or transcript[idx].get("end") or 0.0),
                "speaker": transcript[idx].get("speaker") or "Host",
            }

    return None


def _local_podcast_for_chapter(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    ch_idx: int,
    transcript: list[dict[str, Any]],
) -> dict[str, Any]:
    cid = ch["chapter_id"]
    ch_title = (ch.get("title") or f"Episode Segment {ch_idx + 1}").strip()
    ch_sum = (ch.get("summary") or "").strip()

    # Pick most substantive verbatim transcript segment(s) in chapter
    ranked_segs = sorted(
        [s for s in ch_segments if len((s.get("text") or "").strip()) >= 25],
        key=lambda s: len((s.get("text") or "").strip()),
        reverse=True,
    )
    quotes: list[dict[str, Any]] = []
    for q_idx, seg in enumerate(ranked_segs[:2]):
        raw_quote = seg.get("text", "").strip()
        verified = verify_verbatim_quote(raw_quote, transcript)
        if not verified:
            continue
        quotes.append(PodcastQuoteModel(
            id=f"quote-{cid}-{q_idx}",
            quote=raw_quote,
            speaker=verified["speaker"],
            chapter_id=cid,
            start=verified["start"],
            end=verified["end"],
            timestamp=verified["start"],
            time_formatted=fmt_time(verified["start"]),
        ).model_dump())

    note_line = f"{ch_title}: {ch_sum}" if ch_sum else ch_title
    return {
        "chapter_note": note_line,
        "quotable_moments": quotes,
    }


def _llm_podcast_for_chapter(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    transcript: list[dict[str, Any]],
    max_duration: float,
    title: str,
) -> tuple[dict[str, Any] | None, str]:
    cid = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or "Segment").strip()

    excerpt = "\n".join(
        f"[{fmt_time(float(s.get('start') or c_start))}] {s.get('speaker') or 'Host'}: {s.get('text', '')}"
        for s in ch_segments[:40]
    )[:4500]
    if not excerpt:
        return None, "local"

    safe_title = sanitize_untrusted_for_prompt(title, max_chars=200)
    safe_ch_title = sanitize_untrusted_for_prompt(ch_title, max_chars=200)
    framed_excerpt = frame_untrusted_data("podcast_transcript", excerpt, max_chars=4500)

    prompt = (
        f"Create podcast show notes for ONE chapter of '{safe_title}'.\n"
        f"Chapter ID: {cid} | Topic: {safe_ch_title} | Start: {c_start}s | End: {c_end}s.\n"
        "IMPORTANT: Any entry in quotable_moments MUST be an EXACT word-for-word substring copied from the transcript excerpt below.\n"
        "Do NOT include emojis.\n\n"
        f"{framed_excerpt}\n\n"
        "Return strict JSON:\n"
        "{\n"
        '  "chapter_note": "1-2 engaging sentences summarizing what listeners learn in this segment.",\n'
        f'  "quotable_moments": [{{"id": "quote-{cid}-0", "quote": "Exact verbatim sentence from transcript", "speaker": "Host", "chapter_id": "{cid}", "start": {c_start}, "end": {c_end}, "timestamp": {c_start}, "time_formatted": "{fmt_time(c_start)}"}}]\n'
        "}"
    )

    validated, provider = call_llm_validated(
        prompt,
        ChapterPodcastBatchModel,
        validation_context={"max_duration": max_duration},
    )
    if validated is None:
        return None, "local"

    # Strictly drop any LLM quote that is NOT verbatim in the transcript
    verified_quotes: list[dict[str, Any]] = []
    for q in validated.quotable_moments:
        match = verify_verbatim_quote(q.quote, transcript)
        if not match:
            continue
        verified_quotes.append(PodcastQuoteModel(
            id=q.id,
            quote=q.quote.strip(),
            speaker=match["speaker"],
            chapter_id=cid,
            start=match["start"],
            end=match["end"],
            timestamp=match["start"],
            time_formatted=fmt_time(match["start"]),
        ).model_dump())

    return {
        "chapter_note": validated.chapter_note,
        "quotable_moments": verified_quotes,
    }, provider


def generate_podcast_lens(
    job: dict[str, Any],
    chapter_ids: list[str] | None = None,
    existing_items: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate the `podcast` lens envelope (show notes, YouTube chapter list, verbatim quotes)."""
    title = job.get("title") or (job.get("filename") or "Podcast Episode").rsplit(".", 1)[0]
    transcript = job.get("transcript") or []
    chapters = effective_chapters(job)
    max_duration = max(get_recording_duration(job), max((c["end"] for c in chapters), default=0.0))
    use_hours = max_duration >= 3600

    target_set = set(chapter_ids) if chapter_ids else None
    per_chap: dict[str, dict[str, Any]] = {}
    engines_used: set[str] = set()

    for idx, ch in enumerate(chapters):
        cid = ch["chapter_id"]
        if target_set is not None and cid not in target_set:
            continue
        ch_segments = chapter_transcript_slice(ch, transcript)
        llm_res, provider = _llm_podcast_for_chapter(ch, ch_segments, transcript, max_duration, title)
        if llm_res is not None:
            engines_used.add(provider)
            per_chap[cid] = llm_res
        else:
            engines_used.add("local")
            per_chap[cid] = _local_podcast_for_chapter(ch, ch_segments, idx, transcript)

    prior = existing_items or {}

    # Merge quotes & chapter notes preserving untouched chapters if partial
    quotes_by_cid: dict[str, list[dict]] = {}
    notes_by_cid: dict[str, str] = {}
    if target_set is not None:
        for q in prior.get("quotable_moments") or []:
            cid = q.get("chapter_id")
            if cid and cid not in target_set and verify_verbatim_quote(q.get("quote", ""), transcript):
                quotes_by_cid.setdefault(cid, []).append(q)
        for ch_entry in prior.get("chapter_notes") or []:
            cid = ch_entry.get("chapter_id")
            if cid and cid not in target_set:
                notes_by_cid[cid] = ch_entry.get("note", "")

    for cid, res in per_chap.items():
        quotes_by_cid[cid] = [
            q for q in res["quotable_moments"]
            if verify_verbatim_quote(q.get("quote", ""), transcript)
        ]
        notes_by_cid[cid] = res["chapter_note"]

    merged_quotes: list[dict] = []
    chapter_notes_list: list[dict] = []
    chapter_list_lines: list[str] = []

    for idx, ch in enumerate(chapters):
        cid = ch["chapter_id"]
        merged_quotes.extend(quotes_by_cid.get(cid, []))
        ch_title = (ch.get("title") or f"Chapter {idx + 1}").strip()
        ts_str = fmt_youtube_time(float(ch.get("start") or 0.0), force_hours=use_hours)
        chapter_list_lines.append(f"{ts_str} {ch_title}")
        note_txt = notes_by_cid.get(cid) or ch.get("summary") or ch_title
        chapter_notes_list.append({
            "chapter_id": cid,
            "start": ch["start"],
            "end": ch["end"],
            "timestamp_str": ts_str,
            "title": ch_title,
            "note": note_txt,
        })

    intro_summary = (job.get("summary") or "").strip() or f"Episode highlights and chapter breakdown for {title}."
    show_notes_parts = [
        f"## {title}",
        intro_summary,
        "",
        "### Episode Topics",
        *[f"- {entry['timestamp_str']} {entry['note']}" for entry in chapter_notes_list],
    ]

    generated_by = "gemini" if "gemini" in engines_used else ("openai" if "openai" in engines_used else "local")
    return {
        "generated_by": generated_by,
        "generated_at": datetime.now(UTC).isoformat(),
        "stale": False,
        "items": {
            "show_notes": "\n".join(show_notes_parts).strip(),
            "chapter_list": chapter_list_lines,
            "chapter_list_text": "\n".join(chapter_list_lines),
            "chapter_notes": chapter_notes_list,
            "quotable_moments": merged_quotes,
        },
    }
