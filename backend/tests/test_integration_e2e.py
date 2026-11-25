"""
EchoTag — End-to-End Pipeline Integration Test.

Runs a real audio file through every pipeline stage sequentially:
  Normalisation → Transcription → Sentence Splitting → Speaker Tagging →
  Semantic Segmentation → Summarization → Filler & Dead Air → Q&A Engine → Export
"""
from pathlib import Path

import pytest

_backend_root = Path(__file__).resolve().parents[1]
_test_audio = _backend_root / "test_audio.wav"


@pytest.mark.skipif(not _test_audio.exists(), reason="test_audio.wav not found")
def test_pipeline_e2e():
    """Verify all pipeline stages work together on a real audio file."""
    # 1. Normalization
    from pipeline.audio_normalizer import normalize
    job_id = "test-e2e-run"
    norm_path = normalize(_test_audio, job_id)
    assert norm_path.exists(), "Normalized WAV file must exist"

    # 2. Transcription
    from pipeline.transcription import transcribe
    segments, words = transcribe(norm_path)
    assert isinstance(segments, list), "Segments must be a list"
    assert isinstance(words, list), "Words must be a list"

    # 3. Sentence Splitting & Speaker Tagging
    from pipeline.sentence_splitter import split_into_sentences
    from pipeline.speaker_tagger import tag_speakers
    sentences = split_into_sentences(segments)
    sentences = tag_speakers(sentences)
    assert len(sentences) >= len(segments)

    # 4. Semantic Segmentation
    from pipeline.segmentation import segment
    chapters = segment(sentences)
    assert len(chapters) >= 1, "Must generate at least 1 chapter"
    assert "start" in chapters[0] and "end" in chapters[0]

    # 5. Summarization
    from pipeline.summarization import summarize
    for ch in chapters:
        res = summarize(ch.get("text", ""))
        ch["title"] = res["title"]
        ch["summary"] = res["summary"]
        assert len(ch["title"]) > 0

    # 6. Filler Detection & Dead Air
    from pipeline.dead_air import detect_dead_air
    from pipeline.filler_detection import detect_fillers
    fillers = detect_fillers(words)
    dead_air = detect_dead_air(norm_path)
    assert isinstance(fillers, list)
    assert isinstance(dead_air, list)

    # 7. Q&A Grounded Query
    from pipeline.qa_engine import ask_recording
    qa_res = ask_recording("What is discussed?", sentences, chapters)
    assert "answer" in qa_res
    assert isinstance(qa_res["citations"], list)

    # 8. Export to Markdown
    from app.api.v1.exports import _to_markdown
    fake_job = {
        "filename": "test_audio.wav",
        "chapters": chapters,
        "transcript": sentences,
    }
    md_content = _to_markdown(fake_job)
    assert "# test_audio" in md_content
    assert "## Complete Transcript" in md_content

    # Cleanup temp e2e dir
    import shutil
    temp_dir = _backend_root / "uploads" / job_id
    if temp_dir.exists():
        shutil.rmtree(temp_dir, ignore_errors=True)
