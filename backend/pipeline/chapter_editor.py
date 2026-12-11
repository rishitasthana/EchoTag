"""
EchoTag — Chapter editing (rename, merge with next, split at sentence)
with selective summary recomputation and per-chapter lens staleness tracking.
"""
from __future__ import annotations

import uuid
from typing import Any

from pipeline.lens_common import chapter_transcript_slice, ensure_chapter_ids
from pipeline.summarization import summarize


def _infer_sentence_indices(ch: dict[str, Any], transcript: list[dict[str, Any]]) -> list[int]:
    """Return sorted transcript indices belonging to `ch`, falling back to timestamp overlap."""
    existing = [int(i) for i in (ch.get("sentence_indices") or []) if 0 <= int(i) < len(transcript)]
    if existing:
        return sorted(set(existing))
    c_start = float(ch.get("start") or 0.0)
    c_end = float(ch.get("end") or c_start)
    matched: list[int] = []
    for idx, seg in enumerate(transcript):
        s_start = float(seg.get("start") or 0.0)
        s_end = float(seg.get("end") or s_start)
        mid = (s_start + s_end) / 2.0
        if c_start - 0.25 <= mid <= c_end + 0.25:
            matched.append(idx)
    return matched


def _chapter_text(ch: dict[str, Any], transcript: list[dict[str, Any]]) -> str:
    segs = chapter_transcript_slice(ch, transcript)
    return " ".join((s.get("text") or "").strip() for s in segs if (s.get("text") or "").strip()).strip()


def _recompute_summary(ch: dict[str, Any], transcript: list[dict[str, Any]], overwrite_title: bool) -> dict[str, Any]:
    out = dict(ch)
    text = _chapter_text(out, transcript)
    if text:
        res = summarize(text)
        out["summary"] = res.get("summary") or out.get("summary") or ""
        if overwrite_title or not (out.get("title") or "").strip():
            out["title"] = res.get("title") or out.get("title") or "Untitled Section"
    return out


def mark_lens_outputs_stale(
    lens_outputs: dict[str, Any] | None,
    affected_chapter_ids: list[str],
) -> dict[str, Any]:
    """Mark existing dependent lens outputs stale and record which chapter_ids changed."""
    updated = dict(lens_outputs or {})
    unique_ids = list(dict.fromkeys(cid for cid in affected_chapter_ids if cid))
    for lens_name, env in list(updated.items()):
        if not isinstance(env, dict):
            continue
        new_env = dict(env)
        new_env["stale"] = True
        prev_stale = list(new_env.get("stale_chapter_ids") or [])
        new_env["stale_chapter_ids"] = list(dict.fromkeys(prev_stale + unique_ids))
        updated[lens_name] = new_env
    return updated


def apply_chapter_edit(
    job: dict[str, Any],
    *,
    action: str = "replace",
    chapters_payload: list[dict[str, Any]] | None = None,
    chapter_id: str | None = None,
    title: str | None = None,
    sentence_index: int | None = None,
    recompute_summaries: bool = True,
) -> tuple[list[dict[str, Any]], list[str], list[str]]:
    """
    Apply a rename, merge_next, split, or replace edit to `job['chapters']`.

    Returns:
        (updated_chapters, affected_chapter_ids, summaries_recomputed_ids)
    Raises:
        ValueError: for invalid chapter references or out-of-bounds operations.
    """
    current = ensure_chapter_ids(job.get("chapters") or [])
    transcript = job.get("transcript") or []

    if action == "rename":
        if not chapter_id:
            raise ValueError("chapter_id is required for rename.")
        trimmed = (title or "").strip()
        if not trimmed:
            raise ValueError("New chapter title cannot be empty.")
        found = False
        updated: list[dict[str, Any]] = []
        for ch in current:
            item = dict(ch)
            if item["chapter_id"] == chapter_id:
                item["title"] = trimmed
                found = True
            updated.append(item)
        if not found:
            raise ValueError(f"Chapter '{chapter_id}' not found.")
        return updated, [chapter_id], []

    if action == "merge_next":
        if not chapter_id:
            raise ValueError("chapter_id is required for merge_next.")
        idx = next((i for i, c in enumerate(current) if c["chapter_id"] == chapter_id), -1)
        if idx < 0:
            raise ValueError(f"Chapter '{chapter_id}' not found.")
        if idx >= len(current) - 1:
            raise ValueError("Cannot merge the last chapter with a next chapter.")

        first = dict(current[idx])
        second = dict(current[idx + 1])
        merged_indices = sorted(
            set(_infer_sentence_indices(first, transcript) + _infer_sentence_indices(second, transcript))
        )
        merged_ch: dict[str, Any] = {
            "chapter_id": first["chapter_id"],
            "start": float(first["start"]),
            "end": max(float(second["end"]), float(first["end"])),
            "title": (title or "").strip() or first.get("title") or "Merged Chapter",
            "summary": f"{first.get('summary', '').strip()} {second.get('summary', '').strip()}".strip(),
            "sentence_indices": merged_indices,
        }
        recomputed: list[str] = []
        if recompute_summaries:
            merged_ch = _recompute_summary(merged_ch, transcript, overwrite_title=not bool((title or "").strip()))
            recomputed.append(merged_ch["chapter_id"])

        updated = [dict(c) for c in current[:idx]] + [merged_ch] + [dict(c) for c in current[idx + 2 :]]
        affected = [first["chapter_id"], second["chapter_id"]]
        return updated, affected, recomputed

    if action == "split":
        if not chapter_id or sentence_index is None:
            raise ValueError("chapter_id and sentence_index are required for split.")
        idx = next((i for i, c in enumerate(current) if c["chapter_id"] == chapter_id), -1)
        if idx < 0:
            raise ValueError(f"Chapter '{chapter_id}' not found.")
        target = dict(current[idx])
        ch_indices = _infer_sentence_indices(target, transcript)
        if sentence_index not in ch_indices:
            raise ValueError("Selected sentence_index does not belong to this chapter.")
        split_pos = ch_indices.index(sentence_index)
        if split_pos == 0:
            raise ValueError("Cannot split at the very first sentence of a chapter.")

        left_indices = ch_indices[:split_pos]
        right_indices = ch_indices[split_pos:]
        split_time = float(transcript[sentence_index].get("start") or target["start"])
        split_time = max(float(target["start"]) + 0.01, min(float(target["end"]) - 0.01, split_time))

        left_ch: dict[str, Any] = {
            "chapter_id": target["chapter_id"],
            "start": float(target["start"]),
            "end": round(split_time, 3),
            "title": target.get("title") or "Part 1",
            "summary": target.get("summary") or "",
            "sentence_indices": left_indices,
        }
        right_id = f"ch-{uuid.uuid4().hex[:8]}"
        right_ch: dict[str, Any] = {
            "chapter_id": right_id,
            "start": round(split_time, 3),
            "end": float(target["end"]),
            "title": (title or "").strip() or f"{target.get('title', 'Chapter')} (Part 2)",
            "summary": "",
            "sentence_indices": right_indices,
        }

        recomputed = []
        if recompute_summaries:
            left_ch = _recompute_summary(left_ch, transcript, overwrite_title=False)
            right_ch = _recompute_summary(right_ch, transcript, overwrite_title=not bool((title or "").strip()))
            recomputed.extend([left_ch["chapter_id"], right_ch["chapter_id"]])

        updated = [dict(c) for c in current[:idx]] + [left_ch, right_ch] + [dict(c) for c in current[idx + 1 :]]
        affected = [left_ch["chapter_id"], right_ch["chapter_id"]]
        return updated, affected, recomputed

    # Default 'replace': diff against existing chapters and selectively recompute only bounds/indices changes
    if not chapters_payload:
        raise ValueError("chapters list cannot be empty.")

    old_by_id = {c["chapter_id"]: c for c in current}
    normalized_new = ensure_chapter_ids(chapters_payload)
    updated_list: list[dict[str, Any]] = []
    affected: list[str] = []
    recomputed: list[str] = []

    for new_ch in normalized_new:
        cid = new_ch["chapter_id"]
        old_ch = old_by_id.get(cid)
        item = dict(new_ch)
        if old_ch is None:
            affected.append(cid)
            if recompute_summaries and not (item.get("summary") or "").strip():
                item = _recompute_summary(item, transcript, overwrite_title=False)
                recomputed.append(cid)
        else:
            bounds_changed = (
                abs(float(old_ch["start"]) - float(item["start"])) > 0.05
                or abs(float(old_ch["end"]) - float(item["end"])) > 0.05
                or (old_ch.get("sentence_indices") or []) != (item.get("sentence_indices") or [])
            )
            title_or_summary_changed = (
                (old_ch.get("title") or "") != (item.get("title") or "")
                or (old_ch.get("summary") or "") != (item.get("summary") or "")
            )
            if bounds_changed:
                affected.append(cid)
                if recompute_summaries:
                    item = _recompute_summary(item, transcript, overwrite_title=False)
                    recomputed.append(cid)
            elif title_or_summary_changed:
                affected.append(cid)
            # Preserve untouched thumbnail metadata if not overwritten
            if not item.get("thumbnail_path") and old_ch.get("thumbnail_path"):
                item["thumbnail_path"] = old_ch["thumbnail_path"]
            if not item.get("thumbnail_url") and old_ch.get("thumbnail_url"):
                item["thumbnail_url"] = old_ch["thumbnail_url"]
        updated_list.append(item)

    new_ids = {c["chapter_id"] for c in updated_list}
    for old_id in old_by_id:
        if old_id not in new_ids:
            affected.append(old_id)

    return updated_list, list(dict.fromkeys(affected)), recomputed
