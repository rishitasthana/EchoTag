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
        try:
            _qa_model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2", local_files_only=True)
        except OSError:
            _qa_model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
    return _qa_model


_QA_STOPWORDS = {
    "about", "after", "all", "also", "an", "and", "any", "are", "as", "at", "be", "been",
    "being", "but", "by", "can", "could", "did", "do", "does", "doing", "done", "each",
    "final", "for", "from", "get", "had", "has", "have", "having", "her", "here", "hers",
    "him", "his", "how", "in", "into", "is", "it", "its", "made", "make", "many", "may",
    "might", "more", "most", "much", "must", "my", "no", "not", "now", "of", "on", "one",
    "only", "or", "other", "our", "out", "over", "said", "say", "she", "should", "so",
    "some", "such", "than", "that", "the", "their", "them", "then", "there", "these",
    "they", "this", "those", "through", "to", "too", "under", "up", "use", "used", "using",
    "very", "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom",
    "why", "will", "with", "would", "you", "your",
}


def _format_time(seconds: float) -> str:
    m = int(seconds // 60)
    s = int(seconds % 60)
    return f"{m:02d}:{s:02d}"


def _infer_speaker_from_question(question: str, transcript: list[dict]) -> str | None:
    """Detect natural speaker filter queries like 'what did Elena Vance say about latency'."""
    speakers = {
        str(seg.get("speaker") or "").strip()
        for seg in transcript
        if str(seg.get("speaker") or "").strip()
    }
    if not speakers:
        return None
    q_low = question.lower()
    # Prefer longest full-name match first
    for spk in sorted(speakers, key=len, reverse=True):
        if re.search(rf"\b{re.escape(spk.lower())}\b", q_low):
            return spk
    # Optional unambiguous first-name match when framed around what someone said
    if re.search(r"\b(?:what did|did|when did|how did)\b", q_low):
        for spk in sorted(speakers, key=len, reverse=True):
            first = spk.split()[0].lower()
            if len(first) >= 3 and re.search(rf"\b{re.escape(first)}\b", q_low):
                return spk
    return None


def ask_recording(
    question: str,
    transcript: list[dict],
    chapters: list[dict] | None = None,
    speaker: str | None = None,
) -> dict[str, Any]:
    """
    Answer user query grounded in recording transcript with precise timestamp citations,
    optionally filtered to a specific speaker (explicit param or natural-language query).
    """
    if not transcript:
        return {
            "answer": "This recording has no transcript available yet.",
            "citations": [],
            "confidence": 0.0,
            "speaker_filter": speaker,
        }

    question = question.strip()
    if not question:
        return {
            "answer": "Please ask a question about this recording.",
            "citations": [],
            "confidence": 0.0,
            "speaker_filter": speaker,
        }

    active_speaker = (speaker or "").strip() or _infer_speaker_from_question(question, transcript)

    model = get_qa_model()

    # Build overlapping sentence windows (1-2 sentences) filtered cleanly when speaker filter is set
    windows = []
    for i, seg in enumerate(transcript):
        text = seg.get("text", "").strip()
        seg_speaker = (seg.get("speaker") or "Speaker").strip()
        if not text:
            continue
        if active_speaker and seg_speaker.lower() != active_speaker.lower():
            continue
        next_seg = transcript[i + 1] if i + 1 < len(transcript) else None
        same_next_spk = next_seg and ((next_seg.get("speaker") or "Speaker").strip().lower() == seg_speaker.lower())
        next_text = next_seg.get("text", "").strip() if (next_seg and (not active_speaker or same_next_spk)) else ""
        combined_text = f"{text} {next_text}".strip() if next_text else text
        end_time = next_seg.get("end", seg.get("end", 0.0)) if next_text else seg.get("end", 0.0)

        windows.append({
            "start": seg.get("start", 0.0),
            "end": end_time,
            "speaker": seg_speaker,
            "snippet": text,
            "full_context": combined_text,
        })

    if not windows:
        msg = (
            f"No transcript segments were spoken by '{active_speaker}' in this recording."
            if active_speaker
            else "No spoken text found in transcript."
        )
        return {
            "answer": msg,
            "citations": [],
            "confidence": 0.0,
            "speaker_filter": active_speaker,
        }

    q_emb = model.encode(question, convert_to_numpy=True)
    window_texts = [w["full_context"] for w in windows]
    w_embs = model.encode(window_texts, show_progress_bar=False, convert_to_numpy=True)

    sims = util.cos_sim(q_emb, w_embs)[0].cpu().numpy()

    # Sort candidates by similarity descending
    ranked_indices = np.argsort(-sims)
    top_indices = [idx for idx in ranked_indices if sims[idx] > 0.22][:3]

    if not top_indices:
        # Fallback keyword match check strictly over meaningful content terms (never stopwords)
        q_words = {
            tok for tok in re.findall(r"[a-z0-9]+", question.lower())
            if len(tok) >= 3 and tok not in _QA_STOPWORDS
        }
        min_overlap = 2 if len(q_words) >= 2 else 1
        fallback_matches = []
        if q_words:
            for i, w in enumerate(windows):
                w_words = set(re.findall(r"[a-z0-9]+", w["full_context"].lower()))
                overlap = len(q_words & w_words)
                if overlap >= min_overlap and float(sims[i]) >= 0.08:
                    fallback_matches.append((overlap, float(sims[i]), i))
            fallback_matches.sort(reverse=True)
            if fallback_matches:
                top_indices = [idx for _, _, idx in fallback_matches[:2]]

    if not top_indices:
        return {
            "answer": f"I cannot find any relevant reference to \"{question}\" in this recording.",
            "citations": [],
            "confidence": 0.15,
            "speaker_filter": active_speaker,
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

    # Synthesize natural response (hybrid LLM if configured, else grounded local synthesis)
    primary = citations[0]
    speaker_prefix = f"{primary['speaker']} said" if primary['speaker'] else "The speaker noted"
    answer_parts = [
        f"At [{primary['time_formatted']}], {speaker_prefix}: \"{primary['snippet']}\""
    ]

    if len(citations) > 1:
        secondary = citations[1]
        sec_speaker = f"{secondary['speaker']}" if secondary['speaker'] else "further context"
        answer_parts.append(
            f"\n\nAdditionally at [{secondary['time_formatted']}] ({sec_speaker}): \"{secondary['snippet']}\""
        )

    grounded_answer = "\n".join(answer_parts)

    from app.core.config import settings
    if settings.GEMINI_API_KEY or settings.OPENAI_API_KEY:
        try:
            import httpx
            context_block = "\n".join(
                f"[{c['time_formatted']}] {c['speaker']}: {c['snippet']}" for c in citations
            )
            prompt = (
                f"Answer the user question clearly and accurately in plain English without emojis, "
                f"strictly grounded in these transcript excerpts. Cite timestamps like [MM:SS].\n"
                f"Question: {question}\nExcerpts:\n{context_block}"
            )
            if settings.GEMINI_API_KEY:
                url = (
                    f"https://generativelanguage.googleapis.com/v1beta/models/"
                    f"{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
                )
                r = httpx.post(
                    url,
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                    timeout=20.0,
                )
                if r.status_code == 200:
                    llm_ans = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                    if llm_ans:
                        grounded_answer = llm_ans
            elif settings.OPENAI_API_KEY:
                r = httpx.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                    json={
                        "model": settings.OPENAI_MODEL,
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2,
                    },
                    timeout=20.0,
                )
                if r.status_code == 200:
                    llm_ans = r.json()["choices"][0]["message"]["content"].strip()
                    if llm_ans:
                        grounded_answer = llm_ans
        except Exception as exc:  # noqa: BLE001
            print(f"[qa_engine] Optional LLM synthesis fallback: {exc}")

    confidence = round(float(citations[0]["score"]), 2)

    return {
        "answer": grounded_answer,
        "citations": citations,
        "confidence": max(0.5, min(0.99, confidence)),
        "speaker_filter": active_speaker,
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
        chapters = job.get("chapters", []) or []

        # Check chapters
        for ch_idx, ch in enumerate(chapters):
            ch_title = (ch.get("title") or "").strip()
            ch_summary = (ch.get("summary") or "").strip()
            ch_id = ch.get("chapter_id") or f"ch-{ch_idx + 1}"
            ch_text = f"{ch_title}. {ch_summary}".strip()
            if ch_text:
                items.append({
                    "job_id": job_id,
                    "title": title,
                    "recording_title": title,
                    "filename": filename,
                    "timestamp": ch.get("start", 0.0),
                    "time_formatted": _format_time(ch.get("start", 0.0)),
                    "speaker": "Chapter",
                    "chapter_id": ch_id,
                    "chapter_title": ch_title or f"Chapter {ch_idx + 1}",
                    "thumbnail_url": ch.get("thumbnail_url"),
                    "snippet": f"Chapter: {ch_title} — {ch_summary}" if ch_summary else ch_title,
                    "text_for_embed": ch_text,
                    "type": "chapter",
                })

        # Check transcript segments (attach containing chapter context when present)
        for seg in job.get("transcript", []):
            text = seg.get("text", "").strip()
            if len(text) > 10:
                seg_start = float(seg.get("start", 0.0))
                matched_ch_id = None
                matched_ch_title = None
                matched_thumb = None
                for ch_idx, ch in enumerate(chapters):
                    if float(ch.get("start", 0.0)) <= seg_start <= float(ch.get("end", 0.0)):
                        matched_ch_id = ch.get("chapter_id") or f"ch-{ch_idx + 1}"
                        matched_ch_title = (ch.get("title") or "").strip() or f"Chapter {ch_idx + 1}"
                        matched_thumb = ch.get("thumbnail_url")
                        break
                items.append({
                    "job_id": job_id,
                    "title": title,
                    "recording_title": title,
                    "filename": filename,
                    "timestamp": seg_start,
                    "time_formatted": _format_time(seg_start),
                    "speaker": seg.get("speaker") or "Speaker",
                    "chapter_id": matched_ch_id,
                    "chapter_title": matched_ch_title,
                    "thumbnail_url": matched_thumb,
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
