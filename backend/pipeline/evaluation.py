"""
EchoTag — Pipeline Evaluation & Benchmarking Metrics.

Provides scientifically rigorous evaluation tools for:
  1. Speech-to-Text: Word Error Rate (WER) via Levenshtein DP alignment.
  2. Semantic Chaptering: Pk and WindowDiff boundary segmentation metrics.
"""
from __future__ import annotations

import re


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
