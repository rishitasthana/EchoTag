"""
EchoTag — Tests for Evaluation & Benchmarking Metrics (WER, Pk, WindowDiff).
"""
from pipeline.evaluation import compute_pk, compute_wer, compute_windowdiff


def test_wer_identical_strings():
    ref = "EchoTag provides automated speech intelligence and chaptering"
    hyp = "EchoTag provides automated speech intelligence and chaptering"
    res = compute_wer(ref, hyp)
    assert res["wer"] == 0.0
    assert res["substitutions"] == 0
    assert res["deletions"] == 0
    assert res["insertions"] == 0
    assert res["ref_words"] == 7


def test_wer_with_errors():
    ref = "the quick brown fox jumps over the lazy dog"
    hyp = "the fast brown fox jumps over a lazy dog"  # quick->fast (S), the->a (S)
    res = compute_wer(ref, hyp)
    assert res["substitutions"] == 2
    assert res["wer"] == round(2 / 9, 4)


def test_wer_insertions_and_deletions():
    ref = "deep learning models"
    hyp = "deep neural network learning"  # "models" deleted, "neural network" inserted
    res = compute_wer(ref, hyp)
    assert res["wer"] > 0
    assert res["ref_words"] == 3


def test_pk_and_windowdiff_identical_segmentation():
    # 0 = continuation, 1 = boundary
    ref = [0, 0, 1, 0, 0, 1, 0]
    hyp = [0, 0, 1, 0, 0, 1, 0]
    assert compute_pk(ref, hyp, k=2) == 0.0
    assert compute_windowdiff(ref, hyp, k=2) == 0.0


def test_pk_and_windowdiff_divergent_segmentation():
    ref = [0, 0, 1, 0, 0, 1, 0]
    hyp = [1, 0, 0, 1, 0, 0, 1]
    pk = compute_pk(ref, hyp, k=2)
    wd = compute_windowdiff(ref, hyp, k=2)
    assert pk > 0.0
    assert wd >= pk
