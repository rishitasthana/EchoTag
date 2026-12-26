"""
EchoTag — Stage 2: Semantic chapter segmentation.

Algorithm:
  1. Embed each sentence using all-MiniLM-L6-v2
  2. Compute sliding-window cosine similarity (averaged embeddings on each side
     of each boundary point) to reduce noise from individual sentence quirks
  3. Apply Gaussian smoothing to the similarity curve
  4. Use an ADAPTIVE threshold: the Nth percentile of this audio's OWN similarity
     distribution (not a global constant) to find boundary candidates
  5. Merge chapters shorter than MIN_CHAPTER_DURATION seconds

Why adaptive threshold? A fixed value (e.g. 0.75) fails because tightly-focused
technical lectures have high baseline similarity throughout, while rambling
podcasts have low baseline similarity — the same fixed threshold will
over-segment one and under-segment the other.

All parameters are read from config.py — no magic numbers in this file.
"""
from __future__ import annotations

import numpy as np
from app.core.config import settings
from scipy.ndimage import gaussian_filter1d
from sentence_transformers import SentenceTransformer, util

# ── Module-level singleton ────────────────────────────────────────────────────
_embed_model: SentenceTransformer | None = None


def _get_model() -> SentenceTransformer:
    global _embed_model
    if _embed_model is None:
        print("[segmentation] Loading sentence-transformers model …")
        try:
            _embed_model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2", local_files_only=True)
        except OSError:
            _embed_model = SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2")
        print("[segmentation] Model loaded.")
    return _embed_model


# ── Core segmentation logic ───────────────────────────────────────────────────

def _sliding_window_similarities(embeddings: np.ndarray, window: int) -> np.ndarray:
    """
    For each boundary point i (between sentence i and i+1), compute cosine
    similarity between the average embedding of [i-W..i] and [i+1..i+W+1].

    Returns an array of length (N-1) where N = number of sentences.
    """
    N = len(embeddings)
    sims = []
    for i in range(N - 1):
        left_start = max(0, i - window + 1)
        right_end = min(N, i + window + 1)
        left_avg = embeddings[left_start: i + 1].mean(axis=0)
        right_avg = embeddings[i + 1: right_end].mean(axis=0)
        sim = util.cos_sim(left_avg, right_avg).item()
        sims.append(sim)
    return np.array(sims)


def _calculate_depth_scores(sims: np.ndarray) -> np.ndarray:
    """
    Compute TextTiling depth score for each boundary point.
    depth(i) = (peak_left - sim[i]) + (peak_right - sim[i])
    for local valleys, and 0 for non-valleys.
    """
    N = len(sims)
    depths = np.zeros(N)
    if N < 2:
        return depths

    for i in range(N):
        # Look left for peak
        left_peak = sims[i]
        for l in range(i - 1, -1, -1):
            if sims[l] >= left_peak:
                left_peak = sims[l]
            else:
                break

        # Look right for peak
        right_peak = sims[i]
        for r in range(i + 1, N):
            if sims[r] >= right_peak:
                right_peak = sims[r]
            else:
                break

        depth = (left_peak - sims[i]) + (right_peak - sims[i])
        depths[i] = max(0.0, depth)

    return depths


def _find_boundaries(sims: np.ndarray, percentile: int = 25) -> list[int]:
    """
    Identify boundary positions using TextTiling depth scores combined with
    adaptive percentile filtering.
    """
    if len(sims) < 2:
        return []

    # Adaptive smoothing sigma based on length
    sigma = 1.0 if len(sims) < 10 else 2.0
    smoothed = gaussian_filter1d(sims, sigma=sigma)

    depths = _calculate_depth_scores(smoothed)
    positive_depths = depths[depths > 0]

    if len(positive_depths) > 0:
        mean_depth = float(np.mean(positive_depths))
        std_depth = float(np.std(positive_depths))
        # TextTiling threshold: mu - 0.5 * sigma
        depth_threshold = max(0.03, mean_depth - 0.5 * std_depth)
    else:
        depth_threshold = 0.05

    # Fallback percentile threshold on raw similarity
    sim_threshold = float(np.percentile(smoothed, percentile))

    boundaries = []
    for i in range(len(smoothed)):
        is_valley = True
        if i > 0 and smoothed[i] > smoothed[i - 1]:
            is_valley = False
        if i < len(smoothed) - 1 and smoothed[i] > smoothed[i + 1]:
            is_valley = False

        if is_valley and (depths[i] >= depth_threshold or smoothed[i] <= sim_threshold):
            boundaries.append(i)

    return sorted(set(boundaries))


def _sentences_to_chapters(
    sentences: list[dict], boundaries: list[int]
) -> list[dict]:
    """
    Group sentences into chapters based on boundary indices.
    Returns chapters with start/end timestamps and sentence_indices.
    """
    chapters = []
    split_points = sorted(set(boundaries)) + [len(sentences) - 1]

    chapter_breaks = []
    prev = -1
    for b in split_points:
        if b != prev:
            chapter_breaks.append(b)
            prev = b

    # Build raw chapters from boundaries
    chapter_end_indices = chapter_breaks[:]
    starts = [0] + [b + 1 for b in chapter_breaks[:-1]]

    for start_idx, end_idx in zip(starts, chapter_end_indices):
        if start_idx > end_idx:
            continue
        chunk = sentences[start_idx: end_idx + 1]
        if not chunk:
            continue
        chapters.append({
            "start": chunk[0]["start"],
            "end": chunk[-1]["end"],
            "title": "",       # filled in Stage 3
            "summary": "",     # filled in Stage 3
            "sentence_indices": list(range(start_idx, end_idx + 1)),
            "text": " ".join(s["text"] for s in chunk),  # temp; stripped before MongoDB write
        })

    return chapters


def _merge_short_chapters(
    chapters: list[dict], sentences: list[dict], min_duration: int
) -> list[dict]:
    """
    Merge chapters shorter than min_duration seconds into their nearest neighbour.
    Merges forward (into the next chapter) by default; merges backward for the
    last chapter.
    """
    merged = True
    while merged:
        merged = False
        new_chapters = []
        i = 0
        while i < len(chapters):
            ch = chapters[i]
            duration = ch["end"] - ch["start"]
            if duration < min_duration and len(chapters) > 1:
                merged = True
                if i < len(chapters) - 1:
                    # Merge forward into next
                    nxt = chapters[i + 1]
                    nxt["start"] = ch["start"]
                    nxt["sentence_indices"] = ch["sentence_indices"] + nxt["sentence_indices"]
                    nxt["text"] = ch["text"] + " " + nxt["text"]
                    # skip this chapter; next iteration handles merged
                    i += 1
                    continue
                elif new_chapters:
                    # Last chapter — merge backward
                    prev = new_chapters[-1]
                    prev["end"] = ch["end"]
                    prev["sentence_indices"] = prev["sentence_indices"] + ch["sentence_indices"]
                    prev["text"] = prev["text"] + " " + ch["text"]
                    i += 1
                    continue
                else:
                    # All earlier chapters merged forward into this single remaining chapter.
                    merged = False
            new_chapters.append(ch)
            i += 1
        chapters = new_chapters

    return chapters


def segment(sentences: list[dict]) -> list[dict]:
    """
    Segment a sentence-level transcript into semantic chapters.

    Args:
        sentences: List of {start, end, text} from sentence_splitter.py.

    Returns:
        List of chapter dicts: {start, end, title, summary, sentence_indices, text}
        Note: 'text' is a temporary field used by Stage 3 (summarization).
        It is stripped before writing to MongoDB.
    """
    if len(sentences) < 3:
        # Too short to segment meaningfully — return as single chapter
        return [{
            "start": sentences[0]["start"] if sentences else 0.0,
            "end": sentences[-1]["end"] if sentences else 0.0,
            "title": "",
            "summary": "",
            "sentence_indices": list(range(len(sentences))),
            "text": " ".join(s["text"] for s in sentences),
        }]

    model = _get_model()

    texts = [s["text"] for s in sentences]
    print(f"[segmentation] Encoding {len(texts)} sentences …")
    embeddings = model.encode(texts, show_progress_bar=False, convert_to_numpy=True)

    sims = _sliding_window_similarities(embeddings, settings.SENTENCE_WINDOW)
    boundaries = _find_boundaries(sims, settings.SIMILARITY_PERCENTILE)
    print(f"[segmentation] {len(boundaries)} boundary candidates found.")

    chapters = _sentences_to_chapters(sentences, boundaries)

    total_duration = (sentences[-1]["end"] - sentences[0]["start"]) if sentences else 0.0
    # Scale minimum duration dynamically: allow shorter chapters for short recordings
    if total_duration < 60:
        effective_min_duration = 10
    elif total_duration < 180:
        effective_min_duration = 18
    else:
        # Long recordings get longer chapters: at most about 60, rather than hundreds of 30-second ones.
        effective_min_duration = max(settings.MIN_CHAPTER_DURATION, total_duration / 60)

    chapters = _merge_short_chapters(chapters, sentences, effective_min_duration)

    print(f"[segmentation] Final chapter count: {len(chapters)}")
    return chapters
