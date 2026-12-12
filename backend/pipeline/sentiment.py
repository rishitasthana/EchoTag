"""
EchoTag — Lightweight Sentiment & Emotion Timeline Analyzer.

Lazy-loads `vaderSentiment` (or local NLTK VADER lexicon if cached locally) when
installed; otherwise runs cleanly with an offline lexicon fallback so the app works
100% offline with zero network dependencies.
"""
from __future__ import annotations

import logging
import math
import re
from collections import defaultdict
from typing import Any

from app.core.config import settings

from pipeline.lens_common import fmt_time

logger = logging.getLogger(__name__)

_POS_WORDS = {
    "accurate", "agree", "agreed", "amazing", "benefit", "better", "break", "clear",
    "clean", "complete", "confident", "effective", "efficient", "excellent", "fast",
    "faster", "gain", "gains", "good", "great", "helpful", "improve", "improved",
    "improvement", "intuitive", "love", "nice", "optimal", "optimize", "optimized",
    "perfect", "positive", "powerful", "reliable", "resolved", "ship", "smooth",
    "solid", "speed", "speeds", "strong", "success", "successful", "thanks", "thank",
    "useful", "welcome", "win", "works",
}

_NEG_WORDS = {
    "ambiguous", "broken", "bug", "bugs", "concern", "concerns", "crash", "crashed",
    "critical", "delay", "delayed", "delays", "difficult", "down", "drop", "dropped",
    "error", "errors", "fail", "failed", "failure", "failures", "hard", "harm",
    "issue", "issues", "lag", "latency", "loss", "miss", "missing", "overhead",
    "pain", "poor", "problem", "problems", "reject", "rejected", "risk", "risks",
    "slow", "slower", "stale", "stuck", "unreliable", "warning", "weak", "worse",
    "worst", "wrong",
}

_NEGATIONS = {"not", "no", "never", "neither", "cannot", "cant", "wont", "dont", "didnt", "isnt"}

_ANALYZER: Any = None
_ENGINE_NAME: str | None = None


def _get_sentiment_backend() -> tuple[Any, str]:
    """Lazy-load VADER when installed/available, else return (None, 'offline_lexicon')."""
    global _ANALYZER, _ENGINE_NAME
    if _ENGINE_NAME is not None:
        return _ANALYZER, _ENGINE_NAME

    if settings.ENABLE_SENTIMENT_MODEL:
        try:
            from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer  # type: ignore

            _ANALYZER = SentimentIntensityAnalyzer()
            _ENGINE_NAME = "vader"
            return _ANALYZER, _ENGINE_NAME
        except Exception as exc:  # noqa: BLE001
            logger.debug("Optional vaderSentiment unavailable: %s", exc)

        try:
            from nltk.sentiment.vader import SentimentIntensityAnalyzer

            _ANALYZER = SentimentIntensityAnalyzer()
            _ENGINE_NAME = "nltk_vader"
            return _ANALYZER, _ENGINE_NAME
        except Exception as exc:  # noqa: BLE001
            logger.debug("Optional nltk VADER unavailable: %s", exc)

    _ANALYZER = None
    _ENGINE_NAME = "offline_lexicon"
    return _ANALYZER, _ENGINE_NAME


def _score_sentence_offline(text: str) -> float:
    tokens = re.findall(r"[a-zA-Z']+", (text or "").lower())
    if not tokens:
        return 0.0
    score = 0.0
    for idx, tok in enumerate(tokens):
        clean = tok.replace("'", "")
        flip = -1.0 if (idx > 0 and tokens[idx - 1].replace("'", "") in _NEGATIONS) else 1.0
        if clean in _POS_WORDS:
            score += 0.45 * flip
        elif clean in _NEG_WORDS:
            score -= 0.45 * flip
    return max(-1.0, min(1.0, round(math.tanh(score), 4)))


def score_sentence_sentiment(text: str) -> tuple[float, str, str]:
    """Return `(compound_score [-1..1], label, engine_name)` for one utterance."""
    analyzer, engine = _get_sentiment_backend()
    if analyzer is not None:
        try:
            res = analyzer.polarity_scores(text or "")
            comp = round(float(res.get("compound", 0.0)), 4)
        except Exception:  # noqa: BLE001
            comp = _score_sentence_offline(text)
            engine = "offline_lexicon"
    else:
        comp = _score_sentence_offline(text)

    if comp >= 0.15:
        label = "positive"
    elif comp <= -0.15:
        label = "negative"
    else:
        label = "neutral"
    return comp, label, engine


def _label_from_avg(avg: float) -> str:
    if avg >= 0.12:
        return "positive"
    if avg <= -0.12:
        return "negative"
    return "neutral"


def analyze_sentiment_timeline(
    transcript: list[dict[str, Any]],
    duration: float | None = None,
    window_s: float = 60.0,
) -> dict[str, Any]:
    """
    Score sentences, aggregate sentiment per speaker, and aggregate per `60s` window
    for click-to-seek charts on the Analytics tab.
    """
    if not transcript:
        return {
            "window_seconds": window_s,
            "engine": "offline_lexicon",
            "sentences": [],
            "per_speaker": [],
            "timeline": [],
        }

    scored_sentences: list[dict[str, Any]] = []
    speaker_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    used_engine = "offline_lexicon"

    for seg in transcript:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        start_t = float(seg.get("start") or 0.0)
        end_t = float(seg.get("end") or start_t)
        speaker = (seg.get("speaker") or "Speaker 1").strip()
        score, label, engine = score_sentence_sentiment(text)
        used_engine = engine
        entry = {
            "start": round(start_t, 2),
            "end": round(end_t, 2),
            "time_formatted": fmt_time(start_t),
            "speaker": speaker,
            "score": score,
            "label": label,
        }
        scored_sentences.append(entry)
        speaker_buckets[speaker].append(entry)

    per_speaker: list[dict[str, Any]] = []
    for spk, entries in speaker_buckets.items():
        n = len(entries)
        avg = round(sum(e["score"] for e in entries) / max(1, n), 4)
        pos = sum(1 for e in entries if e["label"] == "positive")
        neg = sum(1 for e in entries if e["label"] == "negative")
        neu = n - pos - neg
        per_speaker.append({
            "speaker": spk,
            "avg_score": avg,
            "label": _label_from_avg(avg),
            "positive_pct": round((pos / n) * 100),
            "neutral_pct": round((neu / n) * 100),
            "negative_pct": round((neg / n) * 100),
            "segments_count": n,
        })

    total_dur = float(duration or 0.0)
    if total_dur <= 0.0 and scored_sentences:
        total_dur = max(e["end"] for e in scored_sentences)
    total_dur = max(window_s if scored_sentences else 60.0, total_dur)

    num_windows = max(1, math.ceil(total_dur / window_s))
    timeline: list[dict[str, Any]] = []
    for idx in range(num_windows):
        w_start = round(idx * window_s, 2)
        w_end = round(min(total_dur, (idx + 1) * window_s), 2)
        in_win = [
            e for e in scored_sentences
            if (w_start <= (e["start"] + e["end"]) / 2.0 < w_end)
            or (idx == num_windows - 1 and w_start <= (e["start"] + e["end"]) / 2.0 <= w_end)
        ]
        if in_win:
            avg = round(sum(e["score"] for e in in_win) / len(in_win), 4)
            spk_counts: dict[str, int] = defaultdict(int)
            for e in in_win:
                spk_counts[e["speaker"]] += 1
            dom_spk = max(spk_counts.items(), key=lambda x: x[1])[0]
        else:
            avg = 0.0
            dom_spk = None
        timeline.append({
            "index": idx,
            "start": w_start,
            "end": w_end,
            "time_formatted": fmt_time(w_start),
            "avg_score": avg,
            "label": _label_from_avg(avg),
            "dominant_speaker": dom_spk,
            "segments_count": len(in_win),
        })

    return {
        "window_seconds": window_s,
        "engine": used_engine,
        "sentences": scored_sentences,
        "per_speaker": per_speaker,
        "timeline": timeline,
    }
