"""
EchoTag — Questions across the whole library (retrieval-augmented generation).

  1. Split    — each transcript becomes overlapping passages of a few sentences.
  2. Embed    — all-MiniLM-L6-v2 turns every passage into a 384-number vector, stored once.
  3. Retrieve — meaning (cosine similarity) and exact words (BM25) each rank the passages, and
                reciprocal rank fusion merges the two rankings.
  4. Locate   — the best sentence inside each passage gives the exact moment to play.
  5. Answer   — an LLM writes an answer that may only cite the numbered sources. Without an API key,
                or when the reply cites nothing valid, the answer is the best quotes instead.

This module has no database access. app/services/library_index.py stores and loads the passages.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Callable
from typing import Any

import numpy as np

from pipeline.lens_common import (
    call_cloud_llm,
    fmt_youtube_time,
    frame_untrusted_data,
    llm_provider_name,
    sanitize_llm_text,
)
from pipeline.qa_engine import _QA_STOPWORDS, get_qa_model

# Raise this when the way passages are built or embedded changes, so that stored ones are rebuilt.
INDEX_VERSION = 1

PASSAGE_WORDS = 80          # the embedding model reads about 200 words at most
OVERLAP_SENTENCES = 1       # so that a thought split between two passages is whole in one of them
MAX_SOURCES = 8
MAX_PER_RECORDING = 4       # keeps one long recording from filling every source
CANDIDATES = 40             # taken from each ranking before they are merged
RRF_K = 60                  # standard constant for reciprocal rank fusion
MIN_SIMILARITY = 0.30       # below this a passage counts only if it shares enough words with the question
MIN_WORD_SHARE = 0.6
MIN_QUOTE_WORDS = 14        # transcripts are often cut mid-sentence, so a shorter quote gets the next line too

NOT_FOUND = "NOT_FOUND"


# ── 1-2. Split and embed ──────────────────────────────────────────────────────

def build_passages(transcript: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group consecutive sentences into passages of about PASSAGE_WORDS words that overlap by a sentence."""
    sentences = [
        {
            "start": float(seg.get("start") or 0.0),
            "end": float(seg.get("end") or seg.get("start") or 0.0),
            "speaker": (seg.get("speaker") or "").strip(),
            "text": (seg.get("text") or "").strip(),
        }
        for seg in transcript
        if (seg.get("text") or "").strip()
    ]
    passages: list[dict[str, Any]] = []
    first = 0
    while first < len(sentences):
        last, words = first, 0
        while last < len(sentences) and (last == first or words < PASSAGE_WORDS):
            words += len(sentences[last]["text"].split())
            last += 1
        group = sentences[first:last]
        passages.append({
            "start": group[0]["start"],
            "end": group[-1]["end"],
            "text": " ".join(s["text"] for s in group),
            "sentences": group,
        })
        if last >= len(sentences):
            break
        first = max(first + 1, last - OVERLAP_SENTENCES)
    return passages


def embed_texts(texts: list[str]) -> np.ndarray:
    """Unit-length float32 vectors, so that a dot product is the cosine similarity."""
    if not texts:
        return np.empty((0, 384), dtype=np.float32)
    vectors = get_qa_model().encode(
        texts, show_progress_bar=False, convert_to_numpy=True, normalize_embeddings=True
    )
    return np.asarray(vectors, dtype=np.float32)


# ── 3. Retrieve ───────────────────────────────────────────────────────────────

def tokenize(text: str) -> list[str]:
    """Lowercase content words, with a plural 's' removed so that 'budgets' finds 'budget'."""
    tokens = []
    for token in re.findall(r"[^\W_]+", (text or "").lower()):
        if token in _QA_STOPWORDS or (len(token) < 2 and not token.isdigit()):
            continue
        tokens.append(token[:-1] if len(token) > 3 and token.endswith("s") and not token.endswith("ss") else token)
    return tokens


def bm25_scores(query: list[str], documents: list[list[str]], k1: float = 1.5, b: float = 0.75) -> np.ndarray:
    """Okapi BM25: rare query words count for more, and long passages get no advantage."""
    scores = np.zeros(len(documents), dtype=np.float32)
    if not documents or not query:
        return scores
    counts = [Counter(doc) for doc in documents]
    average_length = sum(len(doc) for doc in documents) / len(documents) or 1.0
    for term in set(query):
        containing = sum(1 for c in counts if term in c)
        if not containing:
            continue
        idf = math.log(1 + (len(documents) - containing + 0.5) / (containing + 0.5))
        for i, c in enumerate(counts):
            if freq := c.get(term, 0):
                scores[i] += idf * freq * (k1 + 1) / (freq + k1 * (1 - b + b * len(documents[i]) / average_length))
    return scores


def rank_passages(
    question: str,
    question_vector: np.ndarray,
    passages: list[dict[str, Any]],
    vectors: np.ndarray,
    limit: int = MAX_SOURCES,
) -> list[tuple[int, float]]:
    """
    Return (passage index, similarity) for the best passages, best first.
    `search_text` on a passage adds words that are not spoken in it, such as the recording title.
    """
    if not passages:
        return []
    similarity = vectors @ question_vector
    query = tokenize(question)
    documents = [tokenize(f"{p.get('search_text', '')} {p['text']}") for p in passages]
    words = bm25_scores(query, documents)

    fused: dict[int, float] = {}
    for scores in (similarity, words):
        for rank, index in enumerate(np.argsort(-scores, kind="stable")[:CANDIDATES]):
            if scores[index] > 0:
                fused[int(index)] = fused.get(int(index), 0.0) + 1.0 / (RRF_K + rank + 1)

    wanted = set(query)

    def is_relevant(index: int) -> bool:
        if similarity[index] >= MIN_SIMILARITY:
            return True
        return bool(wanted) and len(wanted & set(documents[index])) / len(wanted) >= MIN_WORD_SHARE

    chosen: list[tuple[int, float]] = []
    per_recording: Counter[str] = Counter()
    for index in sorted(fused, key=lambda i: fused[i], reverse=True):
        job_id = passages[index]["job_id"]
        if per_recording[job_id] >= MAX_PER_RECORDING or not is_relevant(index):
            continue
        per_recording[job_id] += 1
        chosen.append((index, float(similarity[index])))
        if len(chosen) == limit:
            break
    return chosen


# ── 4. Locate the exact moment ────────────────────────────────────────────────

def locate_moments(question_vector: np.ndarray, passages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """For each passage, return its sentence that is closest to the question, and more text if that is very short."""
    sentences = [(i, s) for i, p in enumerate(passages) for s in p["sentences"]]
    scores = embed_texts([s["text"] for _, s in sentences]) @ question_vector
    best: dict[int, tuple[float, dict[str, Any]]] = {}
    for (i, sentence), score in zip(sentences, scores, strict=True):
        if i not in best or score > best[i][0]:
            best[i] = (float(score), sentence)
    moments = []
    for i, passage in enumerate(passages):
        group = passage["sentences"]
        position = group.index(best[i][1])
        moment = dict(group[position])
        for following in group[position + 1:]:
            if len(moment["text"].split()) >= MIN_QUOTE_WORDS or following["speaker"] != moment["speaker"]:
                break
            moment["text"] += f" {following['text']}"
            moment["end"] = following["end"]
        moments.append(moment)
    return moments


# ── 5. Answer ─────────────────────────────────────────────────────────────────

_CITATION_RE = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")


def _write_with_llm(question: str, sources: list[dict[str, Any]], llm: Callable[..., str | None]) -> str | None:
    excerpts = "\n\n".join(
        f"[{i}] Recording: {s['recording_title']} | Time: {s['time_formatted']}\n{s['passage']}"
        for i, s in enumerate(sources, start=1)
    )
    prompt = (
        "Answer the question using only the numbered transcript excerpts. Combine recordings where that helps, "
        "and say so when they disagree. Put the number of the supporting excerpt in square brackets after every "
        "statement, for example [2]. Use plain sentences without headings, tables or emojis, 150 words at most. "
        f"If the excerpts do not contain the answer, reply with {NOT_FOUND} and nothing else.\n\n"
        f"{frame_untrusted_data('question', question, max_chars=500)}\n\n"
        f"{frame_untrusted_data('excerpts', excerpts, max_chars=12000)}"
    )
    reply = llm(prompt, json_mode=False)
    return sanitize_llm_text(reply) if reply else None


def _keep_cited(answer: str, sources: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    """Drop citation numbers that match no source, and renumber the cited sources in order of appearance."""
    order: list[int] = []

    def renumber(match: re.Match[str]) -> str:
        kept = []
        for raw in match.group(1).split(","):
            number = int(raw)
            if 1 <= number <= len(sources):
                if number not in order:
                    order.append(number)
                kept.append(f"[{order.index(number) + 1}]")
        return "".join(kept)

    text = _CITATION_RE.sub(renumber, answer)
    text = re.sub(r"\s+([.,;:!?])", r"\1", text)
    return text.strip(), [sources[n - 1] for n in order]


def _quote_sources(sources: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    """The answer without an LLM: what was said, where, in the speaker's own words."""
    picked = sources[:3]
    lines = [
        f"In \"{s['recording_title']}\" at {s['time_formatted']}, "
        f"{s['speaker'] or 'the speaker'} said: \"{s['snippet']}\" [{i}]"
        for i, s in enumerate(picked, start=1)
    ]
    return "\n\n".join(lines), sources


def not_found_answer(recordings_searched: int) -> dict[str, Any]:
    text = (
        "I could not find anything about that in your recordings."
        if recordings_searched
        else "There are no finished recordings to search yet."
    )
    return {"answer": text, "citations": [], "engine": "local", "recordings_searched": recordings_searched}


def answer_question(
    question: str,
    passages: list[dict[str, Any]],
    vectors: np.ndarray,
    recordings_searched: int,
    load_sentences: Callable[[list[dict[str, Any]]], list[dict[str, Any]]] | None = None,
    llm: Callable[..., str | None] | None = None,
) -> dict[str, Any]:
    """
    Answer `question` from passages that carry job_id, recording_title and text.
    `load_sentences` adds "sentences" and "chapter_title" to the few chosen passages, so that the
    caller does not have to load them for the whole library.
    """
    question = question.strip()
    if not passages:
        return not_found_answer(recordings_searched)
    question_vector = embed_texts([question])[0]
    ranked = rank_passages(question, question_vector, passages, vectors)
    if not ranked:
        return not_found_answer(recordings_searched)

    chosen = [passages[i] for i, _ in ranked]
    if load_sentences:
        chosen = load_sentences(chosen)
    sources: list[dict[str, Any]] = []
    seen: set[tuple[str, float]] = set()
    for passage, (_, score), moment in zip(chosen, ranked, locate_moments(question_vector, chosen), strict=True):
        key = (passage["job_id"], moment["start"])
        if key in seen:  # overlapping passages can point at the same sentence
            continue
        seen.add(key)
        sources.append({
            "job_id": passage["job_id"],
            "recording_title": passage["recording_title"],
            "chapter_title": passage.get("chapter_title"),
            "speaker": moment["speaker"] or None,
            "start": moment["start"],
            "end": moment["end"],
            "time_formatted": fmt_youtube_time(moment["start"]),
            "snippet": moment["text"],
            "score": round(score, 3),
            "passage": passage["text"],
        })

    provider = llm_provider_name()
    writer = llm or (call_cloud_llm if provider != "local" else None)
    engine = "local"
    answer, citations = _quote_sources(sources)
    if writer:
        reply = _write_with_llm(question, sources, writer)
        if reply and NOT_FOUND in reply:
            return {**not_found_answer(recordings_searched), "engine": provider}
        if reply:
            text, cited = _keep_cited(reply, sources)
            if cited:  # an answer without a source cannot be checked, so the quotes are better
                answer, citations, engine = text, cited, provider

    return {
        "answer": answer,
        "citations": [
            {"number": i, **{k: v for k, v in c.items() if k != "passage"}}
            for i, c in enumerate(citations, start=1)
        ],
        "engine": engine,
        "recordings_searched": recordings_searched,
    }
