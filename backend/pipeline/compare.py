"""
EchoTag — Compare two recordings (shared topics, unique topics, aligned chapters, diff summary).
"""
from __future__ import annotations

from typing import Any

import numpy as np

from pipeline.lens_common import ensure_chapter_ids, extract_salient_terms, fmt_time
from pipeline.segmentation import _get_model


def _job_topics(job: dict[str, Any]) -> list[str]:
    tags = [str(t).strip() for t in (job.get("tags") or []) if str(t).strip()]
    ch_text = " ".join(
        f"{c.get('title', '')}. {c.get('summary', '')}"
        for c in (job.get("chapters") or [])
    )
    tr_text = " ".join(
        (s.get("text") or "").strip()
        for s in (job.get("transcript") or [])[:40]
    )
    terms = extract_salient_terms(f"{ch_text} {tr_text}", limit=14)
    seen: set[str] = set()
    ordered: list[str] = []
    for item in tags + terms:
        low = item.lower()
        if low not in seen:
            seen.add(low)
            ordered.append(item)
    return ordered[:16]


def _chapter_vecs(chapters: list[dict[str, Any]], model: Any | None) -> tuple[list[np.ndarray], Any | None]:
    vecs: list[np.ndarray] = []
    for ch in chapters:
        emb = ch.get("embedding")
        if emb and isinstance(emb, list) and len(emb) > 0:
            vecs.append(np.asarray(emb, dtype=np.float32))
        else:
            if model is None:
                model = _get_model()
            text = f"{ch.get('title', '')}. {ch.get('summary', '')}".strip() or "Chapter"
            vecs.append(model.encode(text, show_progress_bar=False, convert_to_numpy=True))
    return vecs, model


def _cos(va: np.ndarray, vb: np.ndarray) -> float:
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom <= 1e-8:
        return 0.0
    return float(np.dot(va, vb) / denom)


def compare_recordings(
    job_a: dict[str, Any],
    job_b: dict[str, Any],
    min_similarity: float = 0.25,
) -> dict[str, Any]:
    """Compare two processed recordings cleanly across topics and aligned chapters."""
    title_a = job_a.get("title") or (job_a.get("filename") or "Recording A").rsplit(".", 1)[0]
    title_b = job_b.get("title") or (job_b.get("filename") or "Recording B").rsplit(".", 1)[0]

    topics_a = _job_topics(job_a)
    topics_b = _job_topics(job_b)
    low_a = {t.lower(): t for t in topics_a}
    low_b = {t.lower(): t for t in topics_b}

    shared_keys = [k for k in low_a if k in low_b]
    shared_topics = [low_a[k] for k in shared_keys]
    unique_to_a = [t for t in topics_a if t.lower() not in low_b]
    unique_to_b = [t for t in topics_b if t.lower() not in low_a]

    chs_a = ensure_chapter_ids(job_a.get("chapters") or [])
    chs_b = ensure_chapter_ids(job_b.get("chapters") or [])

    aligned_chapters: list[dict[str, Any]] = []
    if chs_a and chs_b:
        vecs_a, model = _chapter_vecs(chs_a, None)
        vecs_b, _ = _chapter_vecs(chs_b, model)

        for idx_a, ca in enumerate(chs_a):
            best_idx = -1
            best_sim = -1.0
            for idx_b, _cb in enumerate(chs_b):
                sim = _cos(vecs_a[idx_a], vecs_b[idx_b])
                if sim > best_sim:
                    best_sim = sim
                    best_idx = idx_b
            if best_idx >= 0 and best_sim >= min_similarity:
                cb = chs_b[best_idx]
                aligned_chapters.append({
                    "similarity": round(best_sim, 4),
                    "a_chapter": {
                        "chapter_id": ca["chapter_id"],
                        "title": ca.get("title") or f"Chapter {idx_a + 1}",
                        "summary": ca.get("summary") or "",
                        "start": float(ca["start"]),
                        "end": float(ca["end"]),
                        "time_formatted": fmt_time(float(ca["start"])),
                    },
                    "b_chapter": {
                        "chapter_id": cb["chapter_id"],
                        "title": cb.get("title") or f"Chapter {best_idx + 1}",
                        "summary": cb.get("summary") or "",
                        "start": float(cb["start"]),
                        "end": float(cb["end"]),
                        "time_formatted": fmt_time(float(cb["start"])),
                    },
                })
        aligned_chapters.sort(key=lambda pair: pair["similarity"], reverse=True)

    shared_phrase = ", ".join(shared_topics[:4]) if shared_topics else "minimal overlapping concepts"
    a_only_phrase = ", ".join(unique_to_a[:3]) if unique_to_a else "none uniquely highlighted"
    b_only_phrase = ", ".join(unique_to_b[:3]) if unique_to_b else "none uniquely highlighted"

    diff_summary = (
        f"'{title_a}' and '{title_b}' share {len(shared_topics)} topic(s) ({shared_phrase}) "
        f"and align across {len(aligned_chapters)} chapter pair(s). "
        f"'{title_a}' uniquely emphasizes {a_only_phrase}, whereas '{title_b}' emphasizes {b_only_phrase}."
    )

    return {
        "a": {
            "job_id": job_a["job_id"],
            "title": title_a,
            "duration": float(job_a.get("duration") or 0.0),
            "chapters_count": len(chs_a),
        },
        "b": {
            "job_id": job_b["job_id"],
            "title": title_b,
            "duration": float(job_b.get("duration") or 0.0),
            "chapters_count": len(chs_b),
        },
        "shared_topics": shared_topics,
        "unique_to_a": unique_to_a,
        "unique_to_b": unique_to_b,
        "aligned_chapters": aligned_chapters,
        "diff_summary": diff_summary,
    }
