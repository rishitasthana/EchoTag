"""
EchoTag — Ask Your Recording & Semantic Search Engine.

Powers:
  1. Q&A over transcripts with grounded timestamp citations.
  2. Cross-recording semantic search using all-MiniLM-L6-v2 embeddings.
"""
from __future__ import annotations

import re
from typing import Any

import numpy as np
from sentence_transformers import SentenceTransformer, util

# Shared model cache
_qa_model: SentenceTransformer | None = None


def get_qa_model() -> SentenceTransformer:
    global _qa_model
    if _qa_model is None:
        print("[qa_engine] Loading all-MiniLM-L6-v2 embedding model...")
        _qa_model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
    return _qa_model


def _format_time(seconds: float) -> str:
    m = int(seconds // 60)
    s = int(seconds % 60)
    return f"{m:02d}:{s:02d}"


def ask_recording(
    question: str,
    transcript: list[dict],
    chapters: list[dict] | None = None,
) -> dict[str, Any]:
    """
    Answer user query grounded in recording transcript with precise timestamp citations.
    """
    if not transcript:
        return {
            "answer": "This recording has no transcript available yet.",
            "citations": [],
            "confidence": 0.0,
        }

    question = question.strip()
    if not question:
        return {
            "answer": "Please ask a question about this recording.",
            "citations": [],
            "confidence": 0.0,
        }

    model = get_qa_model()

    # Build overlapping sentence windows (1-2 sentences) for context
    windows = []
    for i, seg in enumerate(transcript):
        text = seg.get("text", "").strip()
        if not text:
            continue
        # Join with next sentence if available for richer semantics
        next_text = transcript[i + 1].get("text", "").strip() if i + 1 < len(transcript) else ""
        combined_text = f"{text} {next_text}".strip() if next_text else text
        end_time = transcript[i + 1].get("end", seg.get("end", 0.0)) if next_text else seg.get("end", 0.0)

        windows.append({
            "start": seg.get("start", 0.0),
            "end": end_time,
            "speaker": seg.get("speaker") or "Speaker",
            "snippet": text,
            "full_context": combined_text,
        })

    if not windows:
        return {
            "answer": "No spoken text found in transcript.",
            "citations": [],
            "confidence": 0.0,
        }

    q_emb = model.encode(question, convert_to_numpy=True)
    window_texts = [w["full_context"] for w in windows]
    w_embs = model.encode(window_texts, show_progress_bar=False, convert_to_numpy=True)

    sims = util.cos_sim(q_emb, w_embs)[0].cpu().numpy()

    # Sort candidates by similarity descending
    ranked_indices = np.argsort(-sims)
    top_indices = [idx for idx in ranked_indices if sims[idx] > 0.22][:3]

    if not top_indices:
        # Fallback keyword match check
        q_words = set(re.findall(r"\w+", question.lower())) - {"what", "who", "when", "where", "why", "how", "the", "a", "is", "was", "are"}
        fallback_matches = []
        if q_words:
            for i, w in enumerate(windows):
                w_words = set(re.findall(r"\w+", w["snippet"].lower()))
                overlap = len(q_words & w_words)
                if overlap > 0:
                    fallback_matches.append((overlap, i))
            fallback_matches.sort(reverse=True)
            if fallback_matches:
                top_indices = [idx for _, idx in fallback_matches[:2]]

    if not top_indices:
        return {
            "answer": f"I couldn't find a direct reference to \"{question}\" in this recording.",
            "citations": [],
            "confidence": 0.15,
        }

    citations = []
    seen_times = set()
    for idx in top_indices:
        w = windows[idx]
        t_key = round(w["start"], 1)
        if t_key in seen_times:
            continue
        seen_times.add(t_key)
        citations.append({
            "start": w["start"],
            "end": w["end"],
            "time_formatted": _format_time(w["start"]),
            "speaker": w["speaker"],
            "snippet": w["snippet"],
            "score": round(float(sims[idx]), 3) if idx < len(sims) else 0.5,
        })

    # Synthesize natural response
    primary = citations[0]
    speaker_prefix = f"{primary['speaker']} said" if primary['speaker'] else "The speaker noted"
    answer_parts = [
        f"At **[{primary['time_formatted']}]**, {speaker_prefix}: \"{primary['snippet']}\""
    ]

    if len(citations) > 1:
        secondary = citations[1]
        sec_speaker = f"{secondary['speaker']}" if secondary['speaker'] else "further context"
        answer_parts.append(
            f"\n\nAdditionally at **[{secondary['time_formatted']}]** ({sec_speaker}): \"{secondary['snippet']}\""
        )

    confidence = round(float(citations[0]["score"]), 2)

    return {
        "answer": "\n".join(answer_parts),
        "citations": citations,
        "confidence": max(0.5, min(0.99, confidence)),
    }


def search_all_recordings(
    query: str,
    all_jobs: list[dict[str, Any]],
    top_k: int = 10,
) -> list[dict[str, Any]]:
    """
    Semantic search across multiple recordings' chapters and transcripts.
    """
    query = query.strip()
    if not query or not all_jobs:
        return []

    model = get_qa_model()
    q_emb = model.encode(query, convert_to_numpy=True)

    items = []
    for job in all_jobs:
        job_id = job.get("job_id")
        filename = job.get("filename", "Recording")
        title = job.get("title") or filename.rsplit(".", 1)[0]
        
        # Check chapters
        for ch in job.get("chapters", []):
            ch_title = ch.get("title", "")
            ch_summary = ch.get("summary", "")
            ch_text = f"{ch_title}. {ch_summary}".strip()
            if ch_text:
                items.append({
                    "job_id": job_id,
                    "title": title,
                    "filename": filename,
                    "timestamp": ch.get("start", 0.0),
                    "time_formatted": _format_time(ch.get("start", 0.0)),
                    "speaker": "Chapter",
                    "snippet": f"Chapter: {ch_title} — {ch_summary}" if ch_summary else ch_title,
                    "text_for_embed": ch_text,
                    "type": "chapter",
                })

        # Check transcript segments
        for seg in job.get("transcript", []):
            text = seg.get("text", "").strip()
            if len(text) > 10:
                items.append({
                    "job_id": job_id,
                    "title": title,
                    "filename": filename,
                    "timestamp": seg.get("start", 0.0),
                    "time_formatted": _format_time(seg.get("start", 0.0)),
                    "speaker": seg.get("speaker") or "Speaker",
                    "snippet": text,
                    "text_for_embed": text,
                    "type": "transcript",
                })

    if not items:
        return []

    # Encode items and compute similarities
    corpus_texts = [it["text_for_embed"] for it in items]
    corpus_embs = model.encode(corpus_texts, show_progress_bar=False, convert_to_numpy=True)
    sims = util.cos_sim(q_emb, corpus_embs)[0].cpu().numpy()

    ranked = np.argsort(-sims)
    results = []
    for idx in ranked[:top_k]:
        score = float(sims[idx])
        if score < 0.22:
            break
        item = items[idx].copy()
        item.pop("text_for_embed", None)
        item["score"] = round(score, 3)
        results.append(item)

    return results
