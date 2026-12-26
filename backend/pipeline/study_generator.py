"""
EchoTag — Chapter-Based Study Lens Generator (Hybrid Local + Optional Cloud LLM).

Produces structured learning outputs strictly linked to source chapters and timestamps:
  - Every note section, glossary term, cue card, MCQ, Q&A pair, and concept card
    carries `chapter_id`, `start`, and `end`.
  - Long recordings are processed per-chapter (map-reduce): never sends a full
    multi-hour transcript in a single prompt.
  - Supports partial regeneration via `chapter_ids`.
  - Validates all LLM payloads with Pydantic (retries once, then falls back cleanly).
"""
from __future__ import annotations

import textwrap
from datetime import UTC, datetime
from typing import Any

from pipeline.lens_common import (
    call_llm_validated,
    chapter_transcript_slice,
    effective_chapters,
    extract_salient_terms,
    fmt_time,
    frame_untrusted_data,
    get_recording_duration,
    sanitize_untrusted_for_prompt,
    split_sentences_clean,
    spread,
)
from pipeline.lens_schemas import (
    ChapterStudyBatchModel,
    ConceptCardModel,
    CueCardModel,
    GlossaryTermModel,
    McqQuestionModel,
    NoteSectionModel,
    QaPairModel,
)


def _clamp_timestamp(ts: float, c_start: float, c_end: float, max_duration: float) -> float:
    upper = max(c_end, max_duration, c_start)
    return round(min(max(float(ts), c_start), upper), 2)


def _local_study_for_chapter(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    ch_idx: int,
    fallback_summary: str,
) -> dict[str, Any]:
    """Deterministic offline study artifacts for a single chapter."""
    chapter_id = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or f"Section {ch_idx + 1}").strip()
    ch_sum = (ch.get("summary") or "").strip()

    seg_texts = [s.get("text", "").strip() for s in ch_segments if s.get("text", "").strip()]
    joined_ch_text = " ".join(seg_texts)
    if not ch_sum:
        ch_sum = joined_ch_text[:320].strip() or fallback_summary or f"Key takeaways from {ch_title}."

    bullets = split_sentences_clean(ch_sum)
    for st in seg_texts[:3]:
        if st not in bullets:
            bullets.append(st)
    if not bullets:
        bullets = [ch_sum]

    terms = extract_salient_terms(f"{ch_title}. {ch_sum}. {joined_ch_text}", limit=4)

    # Concept cards for chapter
    concept_cards: list[dict[str, Any]] = []
    for seg in ch_segments[:2]:
        txt = (seg.get("text") or "").strip()
        if len(txt) < 20:
            continue
        seg_start = float(seg.get("start") or c_start)
        seg_end = float(seg.get("end") or max(seg_start, c_end))
        seg_terms = extract_salient_terms(txt, limit=2)
        c_name = seg.get("key_concept") or (" & ".join(t.title() for t in seg_terms) if seg_terms else ch_title)
        concept_cards.append(ConceptCardModel(
            concept=c_name,
            simple_explanation=txt,
            chapter_id=chapter_id,
            start=seg_start,
            end=seg_end,
            timestamp=seg_start,
            time_formatted=fmt_time(seg_start),
            speaker=seg.get("speaker") or "Speaker",
        ).model_dump())

    if not concept_cards:
        concept_cards.append(ConceptCardModel(
            concept=ch_title,
            simple_explanation=ch_sum,
            chapter_id=chapter_id,
            start=c_start,
            end=c_end,
            timestamp=c_start,
            time_formatted=fmt_time(c_start),
            speaker=ch.get("speaker") or "Host",
        ).model_dump())

    note_section = NoteSectionModel(
        chapter_id=chapter_id,
        start=c_start,
        end=c_end,
        heading=ch_title,
        time_range=f"{fmt_time(c_start)} - {fmt_time(c_end)}",
        bullets=bullets[:5],
    ).model_dump()

    glossary_terms: list[dict[str, Any]] = []
    for t in terms[:3]:
        support = next((s for s in ch_segments if t.lower() in (s.get("text") or "").lower()), None)
        t_start = float(support.get("start") or c_start) if support else c_start
        t_end = float(support.get("end") or c_end) if support else c_end
        defn = (support.get("text", "").strip() if support else "") or ch_sum
        glossary_terms.append(GlossaryTermModel(
            term=t.title() if t.islower() else t,
            definition=defn,
            chapter_id=chapter_id,
            start=t_start,
            end=t_end,
        ).model_dump())

    cue_cards = [CueCardModel(
        id=f"card-{chapter_id}-0",
        front=f"What are the main ideas covered in '{ch_title}'?",
        back=ch_sum,
        hint=f"Starts at {fmt_time(c_start)}",
        chapter_id=chapter_id,
        start=c_start,
        end=c_end,
        timestamp=c_start,
        speaker=(ch_segments[0].get("speaker") if ch_segments else None) or ch.get("speaker") or "Host",
    ).model_dump()]

    if glossary_terms:
        gt = glossary_terms[0]
        cue_cards.append(CueCardModel(
            id=f"card-{chapter_id}-1",
            front=f"How does '{gt['term']}' apply inside '{ch_title}'?",
            back=gt["definition"],
            hint=f"Discussed around {fmt_time(gt['start'])}",
            chapter_id=chapter_id,
            start=gt["start"],
            end=gt["end"],
            timestamp=gt["start"],
            speaker="Speaker",
        ).model_dump())

    qa_pairs = [QaPairModel(
        id=f"qa-{chapter_id}-0",
        question=f"Explain the core takeaway from '{ch_title}'.",
        answer=ch_sum,
        chapter_id=chapter_id,
        start=c_start,
        end=c_end,
        timestamp=c_start,
        time_formatted=fmt_time(c_start),
        topic=ch_title,
    ).model_dump()]

    return {
        "chapter_id": chapter_id,
        "title": ch_title,
        "summary": ch_sum,
        "start": c_start,
        "end": c_end,
        "takeaway": f"{ch_title}: {ch_sum}",
        "walkthrough": {
            "index": ch_idx,
            "chapter_id": chapter_id,
            "title": ch_title,
            "plain_explanation": ch_sum,
            "start": c_start,
            "end": c_end,
            "time_formatted": fmt_time(c_start),
        },
        "concept_cards": concept_cards,
        "note_section": note_section,
        "glossary_terms": glossary_terms,
        "cue_cards": cue_cards,
        "qa_pairs": qa_pairs,
        "ppt_slide": {
            "chapter_id": chapter_id,
            "start": c_start,
            "end": c_end,
            "title": f"{ch_idx + 1}. {ch_title}",
            "subtitle": f"Timestamp {fmt_time(c_start)} - {fmt_time(c_end)}",
            "bullets": bullets[:5],
            "speaker_notes": ch_sum,
        },
    }


def _build_chapter_mcqs(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    other_chapters: list[dict[str, Any]],
    ch_idx: int,
    max_duration: float,
) -> list[dict[str, Any]]:
    """Build deterministic validated 4-option MCQ for a chapter using sibling chapter distractors."""
    chapter_id = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or f"Section {ch_idx + 1}").strip()
    correct_ans = (ch.get("summary") or "").strip()
    if not correct_ans and ch_segments:
        correct_ans = " ".join(s.get("text", "").strip() for s in ch_segments[:2]).strip()
    if not correct_ans:
        correct_ans = f"Covers foundational principles introduced in {ch_title}."

    short_correct = correct_ans if len(correct_ans) <= 135 else correct_ans[:132].rstrip() + "..."
    distractor_pool = [
        (oc.get("summary") or "").strip()
        for oc in other_chapters
        if (oc.get("summary") or "").strip() and (oc.get("summary") or "").strip() != correct_ans
    ]
    fallback_distractors = [
        "The topic was named in passing, without any explanation",
        "The speaker answered questions about a different subject",
        "The speaker only introduced themselves and thanked the audience",
        "The recording moved on without covering this topic",
    ]
    distractors: list[str] = []
    for cand in distractor_pool + fallback_distractors:
        trimmed = cand if len(cand) <= 135 else cand[:132].rstrip() + "..."
        if trimmed and trimmed != short_correct and trimmed not in distractors:
            distractors.append(trimmed)
        if len(distractors) == 3:
            break

    correct_pos = ch_idx % 4
    options = distractors[:3]
    options.insert(correct_pos, short_correct)

    ts = _clamp_timestamp(c_start, c_start, c_end, max_duration)
    mcq = McqQuestionModel(
        id=f"mcq-{chapter_id}-0",
        question=f"According to '{ch_title}' ({fmt_time(c_start)}), which summary best matches what was covered?",
        options=options,
        correct_index=correct_pos,
        explanation=f"Verified at {fmt_time(ts)}: {correct_ans}",
        chapter_id=chapter_id,
        start=c_start,
        end=c_end,
        timestamp=ts,
    )
    return [mcq.model_dump()]


def _generate_chapter_with_llm(
    ch: dict[str, Any],
    ch_segments: list[dict[str, Any]],
    all_chapters: list[dict[str, Any]],
    ch_idx: int,
    max_duration: float,
    title: str,
) -> tuple[dict[str, Any] | None, str]:
    """Generate chapter study materials via LLM + Pydantic validation + 1 retry."""
    chapter_id = ch["chapter_id"]
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    ch_title = (ch.get("title") or f"Section {ch_idx + 1}").strip()

    excerpt = "\n".join(
        f"[{fmt_time(float(s.get('start') or c_start))}] {s.get('speaker') or 'Speaker'}: {s.get('text', '')}"
        for s in ch_segments[:40]
    )[:4500]
    if not excerpt:
        return None, "local"

    safe_title = sanitize_untrusted_for_prompt(title, max_chars=200)
    safe_ch_title = sanitize_untrusted_for_prompt(ch_title, max_chars=200)
    framed_excerpt = frame_untrusted_data("chapter_transcript", excerpt, max_chars=4500)

    prompt = (
        f"You are creating interactive study material for ONE chapter of '{safe_title}'.\n"
        f"Chapter ID: {chapter_id} | Title: {safe_ch_title} | Start: {c_start}s | End: {c_end}s | Recording max duration: {max_duration}s\n"
        f"Do NOT include emojis. Every MCQ MUST have strictly 4 non-empty options, correct_index in [0..3], "
        f"non-empty explanation, and timestamp between {c_start} and {max(c_end, c_start)}.\n\n"
        f"{framed_excerpt}\n\n"
        "Return strict JSON matching:\n"
        "{\n"
        '  "simple_explanation": "Plain English explanation of this chapter",\n'
        '  "key_takeaways": ["2-3 bullets"],\n'
        '  "note_bullets": ["2-4 concise study notes"],\n'
        '  "key_terms": [{"term": "...", "definition": "..."}],\n'
        f'  "cue_cards": [{{"id": "card-{chapter_id}-0", "front": "...", "back": "...", "hint": "...", "chapter_id": "{chapter_id}", "start": {c_start}, "end": {c_end}, "timestamp": {c_start}, "speaker": "Host"}}],\n'
        f'  "mcq_questions": [{{"id": "mcq-{chapter_id}-0", "question": "...", "options": ["opt1","opt2","opt3","opt4"], "correct_index": 0, "explanation": "...", "chapter_id": "{chapter_id}", "start": {c_start}, "end": {c_end}, "timestamp": {c_start}}}],\n'
        f'  "qa_pairs": [{{"id": "qa-{chapter_id}-0", "question": "...", "answer": "...", "chapter_id": "{chapter_id}", "start": {c_start}, "end": {c_end}, "timestamp": {c_start}, "time_formatted": "{fmt_time(c_start)}", "topic": "{safe_ch_title}"}}]\n'
        "}"
    )

    validated, provider = call_llm_validated(
        prompt,
        ChapterStudyBatchModel,
        validation_context={"max_duration": max_duration},
    )
    if validated is None:
        return None, "local"

    local_base = _local_study_for_chapter(ch, ch_segments, ch_idx, validated.simple_explanation)
    glossary_terms = [
        GlossaryTermModel(
            term=kt.get("term", "Concept"),
            definition=kt.get("definition", validated.simple_explanation),
            chapter_id=chapter_id,
            start=c_start,
            end=c_end,
        ).model_dump()
        for kt in validated.key_terms[:4]
        if kt.get("term") and kt.get("definition")
    ] or local_base["glossary_terms"]

    local_base.update({
        "takeaway": f"{ch_title}: {validated.simple_explanation}",
        "walkthrough": {
            "index": ch_idx,
            "chapter_id": chapter_id,
            "title": ch_title,
            "plain_explanation": validated.simple_explanation,
            "start": c_start,
            "end": c_end,
            "time_formatted": fmt_time(c_start),
        },
        "note_section": NoteSectionModel(
            chapter_id=chapter_id,
            start=c_start,
            end=c_end,
            heading=ch_title,
            time_range=f"{fmt_time(c_start)} - {fmt_time(c_end)}",
            bullets=validated.note_bullets[:5],
        ).model_dump(),
        "glossary_terms": glossary_terms,
        "cue_cards": [c.model_dump() for c in validated.cue_cards],
        "mcq_questions": [m.model_dump() for m in validated.mcq_questions],
        "qa_pairs": [q.model_dump() for q in validated.qa_pairs],
        "ppt_slide": {
            "chapter_id": chapter_id,
            "start": c_start,
            "end": c_end,
            "title": f"{ch_idx + 1}. {ch_title}",
            "subtitle": f"Timestamp {fmt_time(c_start)} - {fmt_time(c_end)}",
            "bullets": validated.note_bullets[:5],
            "speaker_notes": validated.simple_explanation,
        },
    })
    return local_base, provider


def _unique_terms(terms: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each term once, as defined where it first comes up."""
    seen: dict[str, dict[str, Any]] = {}
    for item in terms:
        seen.setdefault(str(item.get("term") or "").casefold(), item)
    return list(seen.values())


def _merge_study_items(
    title: str,
    job: dict[str, Any],
    chapters: list[dict[str, Any]],
    per_chapter_results: dict[str, dict[str, Any]],
    per_chapter_mcqs: dict[str, list[dict[str, Any]]],
    existing_items: dict[str, Any] | None = None,
    regenerated_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Map-reduce merge across chapters, preserving untouched chapters during partial regeneration."""
    ordered_ids = [ch["chapter_id"] for ch in chapters]
    prior = existing_items or {}

    def _keep_or_replace_list(existing_list: list[dict], key_map: dict[str, list[dict]]) -> list[dict]:
        by_chap: dict[str, list[dict]] = {}
        if regenerated_ids is not None:
            for item in existing_list or []:
                cid = item.get("chapter_id")
                if cid and cid not in regenerated_ids:
                    by_chap.setdefault(cid, []).append(item)
        for cid, items in key_map.items():
            by_chap[cid] = items
        merged: list[dict] = []
        for cid in ordered_ids:
            merged.extend(by_chap.get(cid, []))
        return merged

    note_sections_map = {cid: [res["note_section"]] for cid, res in per_chapter_results.items()}
    existing_sections = ((prior.get("study_notes") or {}).get("sections")) or []
    merged_sections = _keep_or_replace_list(existing_sections, note_sections_map)

    glossary_map = {cid: res["glossary_terms"] for cid, res in per_chapter_results.items()}
    existing_terms = ((prior.get("study_notes") or {}).get("key_terms")) or []
    merged_terms = _unique_terms(_keep_or_replace_list(existing_terms, glossary_map))

    concept_map = {cid: res["concept_cards"] for cid, res in per_chapter_results.items()}
    existing_concepts = ((prior.get("explanation") or {}).get("concept_cards")) or []
    merged_concepts = _keep_or_replace_list(existing_concepts, concept_map)

    walkthrough_map = {cid: [res["walkthrough"]] for cid, res in per_chapter_results.items()}
    existing_walk = ((prior.get("explanation") or {}).get("chapter_walkthrough")) or []
    merged_walkthrough = _keep_or_replace_list(existing_walk, walkthrough_map)

    cue_map = {cid: res["cue_cards"] for cid, res in per_chapter_results.items()}
    merged_cues = _keep_or_replace_list(prior.get("cue_cards") or [], cue_map)

    merged_mcqs = _keep_or_replace_list(prior.get("mcq_questions") or [], per_chapter_mcqs)

    qa_map = {cid: res["qa_pairs"] for cid, res in per_chapter_results.items()}
    merged_qa = _keep_or_replace_list(prior.get("qa_pairs") or [], qa_map)

    slide_map = {cid: [res["ppt_slide"]] for cid, res in per_chapter_results.items()}
    prior_chapter_slides = [
        s for s in (prior.get("ppt_slides") or [])
        if s.get("chapter_id")
    ]
    merged_chapter_slides = _keep_or_replace_list(prior_chapter_slides, slide_map)

    key_takeaways = spread([
        f"{w.get('title')}: {w.get('plain_explanation')}"
        for w in merged_walkthrough
        if w.get("plain_explanation")
    ], 6)

    base_summary = (job.get("summary") or "").strip() or textwrap.shorten(
        " ".join(w.get("plain_explanation", "") for w in spread(merged_walkthrough, 3)), 500, placeholder="…"
    )
    if not base_summary:
        base_summary = f"Structured study guide for {title}."

    terms_list = extract_salient_terms(f"{title}. {base_summary}", limit=4)
    simple_summary = (
        f"In plain terms, '{title}' walks through {', '.join(terms_list) if terms_list else 'its core ideas'}. "
        f"{base_summary}"
    ).strip()

    cover_slide = {
        "title": title,
        "subtitle": job.get("subtitle") or "AI-Generated Study & Presentation Deck",
        "bullets": [
            f"Detected Language: {(job.get('language') or 'en').upper()}",
            f"Total Chapters: {len(chapters)} | Transcript Segments: {len(job.get('transcript') or [])}",
            f"Key Focus Areas: {', '.join(t['term'] for t in spread(merged_terms, 5)) or 'Core Concepts'}",
        ],
        "speaker_notes": base_summary,
    }
    overview_slide = {
        "title": "Executive Overview & Simple Explanation",
        "subtitle": "Core insights in plain language",
        "bullets": key_takeaways[:5] or [base_summary],
        "speaker_notes": simple_summary,
    }
    ppt_slides = [cover_slide, overview_slide, *merged_chapter_slides]

    if merged_cues:
        ppt_slides.append({
            "title": "Key Study Cue Cards",
            "subtitle": "Active recall prompts for review",
            "bullets": [f"{c['front']} -> {textwrap.shorten(c['back'], 110, placeholder='…')}" for c in spread(merged_cues, 4)],
            "speaker_notes": "Use these flashcards for active recall.",
        })

    if merged_mcqs:
        ppt_slides.append({
            "title": "Knowledge Check (Quick Quiz)",
            "subtitle": "Self-assessment questions from this session",
            "bullets": [f"Q{i + 1}: {q['question']}" for i, q in enumerate(spread(merged_mcqs, 3))],
            "speaker_notes": "See Study Quiz tab or DOCX export for full answer key.",
        })

    return {
        "explanation": {
            "simple_summary": simple_summary,
            "key_takeaways": key_takeaways,
            "concept_cards": merged_concepts,
            "chapter_walkthrough": merged_walkthrough,
        },
        "study_notes": {
            "overview": base_summary,
            "sections": merged_sections,
            "key_terms": spread(merged_terms, 24),
        },
        "cue_cards": merged_cues,
        "mcq_questions": merged_mcqs,
        "qa_pairs": merged_qa,
        "ppt_slides": ppt_slides,
    }


def generate_study_lens(
    job: dict[str, Any],
    chapter_ids: list[str] | None = None,
    existing_items: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Generate the complete `study` lens envelope:
      { generated_by, generated_at, stale: False, items: {...} }
    """
    title = job.get("title") or (job.get("filename") or "Recording").rsplit(".", 1)[0]
    transcript = job.get("transcript") or []
    chapters = effective_chapters(job)
    max_duration = max(get_recording_duration(job), max((c["end"] for c in chapters), default=0.0))

    target_set = set(chapter_ids) if chapter_ids else None
    per_chapter_results: dict[str, dict[str, Any]] = {}
    per_chapter_mcqs: dict[str, list[dict[str, Any]]] = {}
    engines_used: set[str] = set()

    for idx, ch in enumerate(chapters):
        cid = ch["chapter_id"]
        if target_set is not None and cid not in target_set:
            continue

        ch_segments = chapter_transcript_slice(ch, transcript)
        llm_res, provider = _generate_chapter_with_llm(
            ch, ch_segments, chapters, idx, max_duration, title,
        )
        if llm_res is not None:
            engines_used.add(provider)
            per_chapter_results[cid] = llm_res
            per_chapter_mcqs[cid] = llm_res["mcq_questions"]
        else:
            engines_used.add("local")
            local_res = _local_study_for_chapter(ch, ch_segments, idx, job.get("summary") or "")
            per_chapter_results[cid] = local_res
            other_chs = [c for c in chapters if c["chapter_id"] != cid]
            per_chapter_mcqs[cid] = _build_chapter_mcqs(ch, ch_segments, other_chs, idx, max_duration)

    merged_items = _merge_study_items(
        title=title,
        job=job,
        chapters=chapters,
        per_chapter_results=per_chapter_results,
        per_chapter_mcqs=per_chapter_mcqs,
        existing_items=existing_items,
        regenerated_ids=target_set,
    )

    generated_by = "gemini" if "gemini" in engines_used else ("openai" if "openai" in engines_used else "local")
    merged_items["engine"] = generated_by

    return {
        "generated_by": generated_by,
        "generated_at": datetime.now(UTC).isoformat(),
        "stale": False,
        "items": merged_items,
    }


def generate_study_guide(job: dict[str, Any]) -> dict[str, Any]:
    """Backward-compatible wrapper returning the inner `items` dict for legacy callers & exports."""
    envelope = generate_study_lens(job)
    return envelope["items"]
