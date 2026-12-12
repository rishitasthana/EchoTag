"""
EchoTag — Sentence & chapter embedding storage and cross-recording chapter similarity.
"""
from __future__ import annotations

from typing import Any

import numpy as np
from app.core.config import settings

from pipeline.lens_common import fmt_time
from pipeline.segmentation import _get_model


def _round_vec(vec: np.ndarray) -> list[float]:
    return [round(float(x), 5) for x in vec.tolist()]


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom <= 1e-8:
        return 0.0
    return float(np.dot(va, vb) / denom)


def compute_embeddings(
    sentences: list[dict[str, Any]],
    chapters: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Encode sentences and chapters with all-MiniLM-L6-v2 and return updated copies
    carrying `embedding` float vectors for persistence and fast cross-recording lookup.
    """
    model = _get_model()

    updated_sentences = [dict(s) for s in sentences]
    sent_texts = [(s.get("text") or "").strip() or " " for s in updated_sentences]
    sent_vecs = (
        model.encode(sent_texts, show_progress_bar=False, convert_to_numpy=True)
        if updated_sentences
        else np.empty((0, 384), dtype=np.float32)
    )
    for idx, s in enumerate(updated_sentences):
        s["embedding"] = _round_vec(sent_vecs[idx])

    updated_chapters = [dict(c) for c in chapters]
    ch_texts = [
        f"{c.get('title', '')}. {c.get('summary', '')}".strip() or "Chapter"
        for c in updated_chapters
    ]
    ch_vecs = (
        model.encode(ch_texts, show_progress_bar=False, convert_to_numpy=True)
        if updated_chapters
        else np.empty((0, 384), dtype=np.float32)
    )
    for idx, c in enumerate(updated_chapters):
        c["embedding"] = _round_vec(ch_vecs[idx])

    return updated_sentences, updated_chapters


def find_related_chapters(
    source_job_id: str,
    target_chapter: dict[str, Any],
    other_jobs: list[dict[str, Any]],
    top_n: int | None = None,
    min_score: float | None = None,
) -> list[dict[str, Any]]:
    """
    Return top N semantically similar chapters from the user's OTHER recordings
    above `min_score` using stored chapter embeddings (computing missing ones on demand).
    """
    top_k = top_n if top_n is not None else settings.RELATED_CHAPTERS_TOP_N
    threshold = min_score if min_score is not None else settings.RELATED_CHAPTERS_MIN_SCORE

    target_emb = target_chapter.get("embedding")
    model = None
    if not target_emb:
        model = _get_model()
        text = f"{target_chapter.get('title', '')}. {target_chapter.get('summary', '')}".strip() or "Chapter"
        target_emb = _round_vec(model.encode(text, show_progress_bar=False, convert_to_numpy=True))

    candidates: list[dict[str, Any]] = []
    for job in other_jobs:
        jid = job.get("job_id")
        if not jid or jid == source_job_id:
            continue
        rec_title = job.get("title") or (job.get("filename") or "Recording").rsplit(".", 1)[0]
        for idx, ch in enumerate(job.get("chapters") or []):
            cid = ch.get("chapter_id") or f"ch-{idx}"
            ch_emb = ch.get("embedding")
            if not ch_emb:
                if model is None:
                    model = _get_model()
                ch_text = f"{ch.get('title', '')}. {ch.get('summary', '')}".strip() or "Chapter"
                ch_emb = _round_vec(model.encode(ch_text, show_progress_bar=False, convert_to_numpy=True))
            score = _cosine_similarity(target_emb, ch_emb)
            if score >= threshold:
                start_t = float(ch.get("start") or ch.get("start_time") or 0.0)
                candidates.append({
                    "job_id": jid,
                    "recording_title": rec_title,
                    "chapter_id": cid,
                    "chapter_title": ch.get("title") or f"Chapter {idx + 1}",
                    "summary": ch.get("summary") or "",
                    "timestamp": start_t,
                    "time_formatted": fmt_time(start_t),
                    "thumbnail_url": ch.get("thumbnail_url") or f"/api/v1/jobs/{jid}/chapters/{cid}/thumbnail",
                    "score": round(score, 4),
                })

    candidates.sort(key=lambda item: item["score"], reverse=True)
    return candidates[:top_k]
