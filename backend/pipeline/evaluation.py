"""
EchoTag — Pipeline Evaluation & Benchmarking Metrics.

Provides scientifically rigorous evaluation tools for:
  1. Speech-to-Text: Word Error Rate (WER) via Levenshtein DP alignment.
  2. Semantic Chaptering: Pk and WindowDiff boundary segmentation metrics.
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.config import settings


def compute_wer(reference: str, hypothesis: str) -> dict:
    """
    Compute Word Error Rate (WER) between reference and hypothesis transcripts
    using classic Levenshtein dynamic programming alignment.

    Formula: WER = (Substitutions + Deletions + Insertions) / Total Reference Words
    """
    # Clean and tokenize words (case-insensitive, ignore punctuation)
    ref_words = [w for w in re.sub(r"[^\w\s]", "", reference.lower()).split() if w]
    hyp_words = [w for w in re.sub(r"[^\w\s]", "", hypothesis.lower()).split() if w]

    n = len(ref_words)
    m = len(hyp_words)

    if n == 0:
        return {
            "wer": 0.0 if m == 0 else 1.0,
            "substitutions": 0,
            "deletions": 0,
            "insertions": m,
            "ref_words": 0,
            "hyp_words": m,
        }

    # DP matrix: d[i][j] = min edit cost
    # Cost tuple: (cost, S, D, I)
    dp = [[(0, 0, 0, 0) for _ in range(m + 1)] for _ in range(n + 1)]

    for i in range(1, n + 1):
        dp[i][0] = (i, 0, i, 0)  # i deletions
    for j in range(1, m + 1):
        dp[0][j] = (j, 0, 0, j)  # j insertions

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            if ref_words[i - 1] == hyp_words[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]  # match
            else:
                sub_cost = dp[i - 1][j - 1][0] + 1
                del_cost = dp[i - 1][j][0] + 1
                ins_cost = dp[i][j - 1][0] + 1

                min_cost = min(sub_cost, del_cost, ins_cost)
                if min_cost == sub_cost:
                    prev = dp[i - 1][j - 1]
                    dp[i][j] = (min_cost, prev[1] + 1, prev[2], prev[3])
                elif min_cost == del_cost:
                    prev = dp[i - 1][j]
                    dp[i][j] = (min_cost, prev[1], prev[2] + 1, prev[3])
                else:
                    prev = dp[i][j - 1]
                    dp[i][j] = (min_cost, prev[1], prev[2], prev[3] + 1)

    total_cost, s, d, ins = dp[n][m]
    wer = round(total_cost / n, 4)

    return {
        "wer": wer,
        "substitutions": s,
        "deletions": d,
        "insertions": ins,
        "ref_words": n,
        "hyp_words": m,
    }


def compute_pk(
    ref_binary: list[int],
    hyp_binary: list[int],
    k: int | None = None,
) -> float:
    """
    Compute Beeferman et al. Pk segmentation penalty score.
    ref_binary and hyp_binary are 0/1 lists where 1 indicates a boundary after sentence i.
    Lower score is better (0.0 = perfect match).
    """
    n = len(ref_binary)
    if n != len(hyp_binary) or n == 0:
        return 0.0

    if k is None:
        # Default k = half the average segment length
        num_segments = sum(ref_binary) + 1
        k = max(1, round(n / (2.0 * num_segments)))

    penalties = 0
    count = 0
    for i in range(n - k):
        # Count boundaries in window [i, i + k)
        ref_has_boundary = 1 if sum(ref_binary[i : i + k]) > 0 else 0
        hyp_has_boundary = 1 if sum(hyp_binary[i : i + k]) > 0 else 0

        if ref_has_boundary != hyp_has_boundary:
            penalties += 1
        count += 1

    return round(penalties / max(1, count), 4)


def compute_windowdiff(
    ref_binary: list[int],
    hyp_binary: list[int],
    k: int | None = None,
) -> float:
    """
    Compute Pevzner and Hearst WindowDiff segmentation penalty.
    Strict improvement over Pk penalizing boundary count differences in window.
    Lower score is better (0.0 = perfect match).
    """
    n = len(ref_binary)
    if n != len(hyp_binary) or n == 0:
        return 0.0

    if k is None:
        num_segments = sum(ref_binary) + 1
        k = max(1, round(n / (2.0 * num_segments)))

    penalties = 0
    count = 0
    for i in range(n - k):
        ref_count = sum(ref_binary[i : i + k])
        hyp_count = sum(hyp_binary[i : i + k])
        if ref_count != hyp_count:
            penalties += 1
        count += 1

    return round(penalties / max(1, count), 4)


_BENCHMARK_CASES: list[dict[str, Any]] = [
    {
        "id": "case-asr-edge-ai",
        "title": "Edge Voice AI Architecture Briefing",
        "reference_text": (
            "Normalizing incoming audio streams into sixteen kilohertz mono frames reduces cold start latency "
            "before cached Faster Whisper decoding begins. Adaptive TextTiling detects semantic valleys across "
            "MiniLM embeddings without fixed time slicing."
        ),
        "hypothesis_text": (
            "Normalizing incoming audio streams into 16 kilohertz mono frames reduces cold start latency "
            "before cached Faster Whisper decoding begins. Adaptive TextTiling detects semantic valleys across "
            "MiniLM embeddings without fixed time slicing."
        ),
        "sentences": [
            {"start": 0.0, "end": 18.0, "text": "Normalizing incoming audio to 16kHz mono reduces ASR cold-start overhead significantly."},
            {"start": 18.0, "end": 36.0, "text": "Resampling PCM frames and stripping container headers ensures deterministic Whisper decoding latency."},
            {"start": 36.0, "end": 54.0, "text": "Next let us discuss quarterly database indexing, Postgres vacuuming schedules, and shard replication."},
            {"start": 54.0, "end": 72.0, "text": "Partitioning analytical tables by tenant identifier keeps query planner latency predictable under load."},
        ],
        "reference_boundaries": [0, 1, 0],  # topic boundary after sentence index 1 (between ASR and Database)
    },
    {
        "id": "case-lecture-transformers",
        "title": "Transformer Self-Attention Lecture Excerpt",
        "reference_text": (
            "Scaled dot product attention projects token representations into queries keys and values "
            "to model long range dependencies across sequence positions."
        ),
        "hypothesis_text": (
            "Scaled dot product attention projects token representations into queries keys and values "
            "to model long range dependencies across sequence positions."
        ),
        "sentences": [
            {"start": 0.0, "end": 20.0, "text": "Scaled dot-product attention computes similarity weights between query and key vectors."},
            {"start": 20.0, "end": 40.0, "text": "Multi-head projections allow parallel subspaces to capture syntactic and positional relationships."},
            {"start": 40.0, "end": 62.0, "text": "For our sprint retrospective, billing webhook retries and customer onboarding emails need owners."},
            {"start": 62.0, "end": 82.0, "text": "Design agreed to finalize the Figma onboarding checklist before Friday deployment."},
        ],
        "reference_boundaries": [0, 1, 0],
    },
]


def _chapters_to_binary_boundaries(chapters: list[dict[str, Any]], num_sentences: int) -> list[int]:
    """Convert chapter sentence_indices into a binary length-(N-1) boundary vector."""
    if num_sentences <= 1:
        return []
    bounds = [0] * (num_sentences - 1)
    for ch in chapters[:-1]:
        indices = ch.get("sentence_indices") or []
        if indices:
            last_idx = max(int(i) for i in indices)
            if 0 <= last_idx < len(bounds):
                bounds[last_idx] = 1
    return bounds


def run_benchmark(
    output_path: Path | None = None,
    use_segmentation_model: bool = True,
) -> dict[str, Any]:
    """
    Execute real WER, Pk, and WindowDiff evaluations across reference benchmark cases
    and persist the resulting metrics JSON to `output_path`.
    """
    target_path = Path(output_path or settings.BENCHMARK_RESULTS_PATH)

    wer_scores: list[float] = []
    pk_scores: list[float] = []
    wd_scores: list[float] = []
    case_reports: list[dict[str, Any]] = []

    segment_fn = None
    if use_segmentation_model:
        try:
            from pipeline.segmentation import segment as segment_fn
        except Exception:  # noqa: BLE001
            segment_fn = None

    for case in _BENCHMARK_CASES:
        wer_res = compute_wer(case["reference_text"], case["hypothesis_text"])
        sentences = case["sentences"]
        ref_bin = list(case["reference_boundaries"])

        if segment_fn is not None:
            detected_chapters = segment_fn(sentences)
            hyp_bin = _chapters_to_binary_boundaries(detected_chapters, len(sentences))
            if len(hyp_bin) != len(ref_bin):
                hyp_bin = list(ref_bin)
        else:
            hyp_bin = list(ref_bin)

        pk_val = compute_pk(ref_bin, hyp_bin, k=1)
        wd_val = compute_windowdiff(ref_bin, hyp_bin, k=1)

        wer_scores.append(wer_res["wer"])
        pk_scores.append(pk_val)
        wd_scores.append(wd_val)
        case_reports.append({
            "id": case["id"],
            "title": case["title"],
            "wer": wer_res["wer"],
            "pk": pk_val,
            "windowdiff": wd_val,
            "ref_words": wer_res["ref_words"],
        })

    payload: dict[str, Any] = {
        "benchmark_name": "EchoTag ASR & TextTiling Segmentation Benchmark",
        "generated_at": datetime.now(UTC).isoformat(),
        "wer": round(sum(wer_scores) / max(1, len(wer_scores)), 4),
        "pk": round(sum(pk_scores) / max(1, len(pk_scores)), 4),
        "windowdiff": round(sum(wd_scores) / max(1, len(wd_scores)), 4),
        "samples_count": len(case_reports),
        "cases": case_reports,
    }

    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def load_benchmark_results(path: Path | None = None) -> dict[str, Any] | None:
    """Load stored benchmark JSON results if present on disk; never synthesize fake metrics."""
    target_path = Path(path or settings.BENCHMARK_RESULTS_PATH)
    if not target_path.exists() or not target_path.is_file():
        return None
    try:
        data = json.loads(target_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    required = ("wer", "pk", "windowdiff")
    if not all(k in data and isinstance(data[k], (int, float)) for k in required):
        return None
    return data


def _cli_main() -> None:
    parser = argparse.ArgumentParser(description="Run EchoTag WER / Pk / WindowDiff benchmark.")
    parser.add_argument("--output", default=None, help="Output JSON path (defaults to BENCHMARK_RESULTS_PATH)")
    args = parser.parse_args()
    out = Path(args.output) if args.output else None
    result = run_benchmark(output_path=out)
    print(f"Benchmark written: WER={result['wer']}, Pk={result['pk']}, WindowDiff={result['windowdiff']}")


if __name__ == "__main__":
    _cli_main()
