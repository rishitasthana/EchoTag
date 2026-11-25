"""
EchoTag — Pipeline unit tests.

Tests each pipeline stage independently with minimal fixtures.
Run with: pytest backend/tests/ -v
"""
from unittest.mock import patch

# ══════════════════════════════════════════════════════════════════════════════
# Sentence Splitter Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestSentenceSplitter:
    """Tests for pipeline.sentence_splitter."""

    def test_single_sentence_passthrough(self):
        from pipeline.sentence_splitter import split_into_sentences
        segments = [{"start": 0.0, "end": 5.0, "text": "Hello world this is a test."}]
        result = split_into_sentences(segments)
        assert len(result) == 1
        assert result[0]["text"] == "Hello world this is a test."
        assert result[0]["start"] == 0.0
        assert result[0]["end"] == 5.0

    def test_multi_sentence_split(self):
        from pipeline.sentence_splitter import split_into_sentences
        segments = [{
            "start": 0.0, "end": 10.0,
            "text": "First sentence here is long enough. Second sentence here is also long."
        }]
        result = split_into_sentences(segments)
        assert len(result) == 2
        assert "First" in result[0]["text"]
        assert "Second" in result[1]["text"]
        # Timestamps should be interpolated, not identical
        assert result[0]["start"] < result[1]["start"]

    def test_short_fragment_merge(self):
        from pipeline.sentence_splitter import split_into_sentences
        segments = [
            {"start": 0.0, "end": 3.0, "text": "OK."},
            {"start": 3.0, "end": 10.0, "text": "This is a longer sentence that should stand alone."},
        ]
        result = split_into_sentences(segments)
        # "OK." is < 4 words so it might be merged or standalone
        # depending on MIN_WORDS. At least one result should exist.
        assert len(result) >= 1
        assert all(r["start"] <= r["end"] for r in result)

    def test_empty_segments(self):
        from pipeline.sentence_splitter import split_into_sentences
        result = split_into_sentences([])
        assert result == []

    def test_whitespace_only_segment(self):
        from pipeline.sentence_splitter import split_into_sentences
        segments = [{"start": 0.0, "end": 1.0, "text": "   "}]
        result = split_into_sentences(segments)
        assert result == []


# ══════════════════════════════════════════════════════════════════════════════
# Filler Detection Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestFillerDetection:
    """Tests for pipeline.filler_detection."""

    def test_detects_common_fillers(self):
        from pipeline.filler_detection import detect_fillers
        words = [
            {"start": 0.0, "end": 0.3, "word": "um"},
            {"start": 0.5, "end": 0.8, "word": "so"},
            {"start": 1.0, "end": 1.3, "word": "uh"},
            {"start": 1.5, "end": 2.0, "word": "basically"},
        ]
        result = detect_fillers(words)
        assert 0.0 in result   # "um"
        assert 1.0 in result   # "uh"
        assert 1.5 in result   # "basically"
        assert 0.5 not in result  # "so" is not a filler

    def test_case_insensitive(self):
        from pipeline.filler_detection import detect_fillers
        words = [{"start": 0.0, "end": 0.3, "word": "UM"}]
        result = detect_fillers(words)
        assert 0.0 in result

    def test_strips_punctuation(self):
        from pipeline.filler_detection import detect_fillers
        words = [{"start": 0.0, "end": 0.3, "word": "um,"}]
        result = detect_fillers(words)
        assert 0.0 in result

    def test_no_fillers(self):
        from pipeline.filler_detection import detect_fillers
        words = [
            {"start": 0.0, "end": 0.5, "word": "machine"},
            {"start": 0.5, "end": 1.0, "word": "learning"},
        ]
        result = detect_fillers(words)
        assert result == []

    def test_empty_input(self):
        from pipeline.filler_detection import detect_fillers
        assert detect_fillers([]) == []


# ══════════════════════════════════════════════════════════════════════════════
# Speaker Tagger Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestSpeakerTagger:
    """Tests for pipeline.speaker_tagger."""

    def test_single_speaker_continuation(self):
        from pipeline.speaker_tagger import tag_speakers
        sentences = [
            {"start": 0.0, "end": 2.0, "text": "First sentence."},
            {"start": 2.2, "end": 4.5, "text": "Second sentence."},
        ]
        res = tag_speakers(sentences, silence_threshold_s=1.0)
        assert res[0]["speaker"] == "Speaker 1"
        assert res[1]["speaker"] == "Speaker 1"

    def test_speaker_switch_on_pause(self):
        from pipeline.speaker_tagger import tag_speakers
        sentences = [
            {"start": 0.0, "end": 2.0, "text": "First speaker talks."},
            {"start": 4.0, "end": 6.5, "text": "Second speaker responds after pause."},
        ]
        res = tag_speakers(sentences, silence_threshold_s=1.0)
        assert res[0]["speaker"] == "Speaker 1"
        assert res[1]["speaker"] == "Speaker 2"


# ══════════════════════════════════════════════════════════════════════════════
# Summarization Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestSummarization:
    """Tests for pipeline.summarization title generation logic."""

    def test_empty_text_returns_untitled(self):
        from pipeline.summarization import summarize
        # Mock the model to avoid loading it
        with patch("pipeline.summarization._get_model"):
            result = summarize("")
            assert result["title"] == "Untitled Section"
            assert result["summary"] == ""

    def test_generate_title_short_summary(self):
        from pipeline.summarization import _generate_title
        with patch("pipeline.summarization._run_model", return_value="Deep Learning NLP"):
            title = _generate_title("Deep learning transforms NLP.")
            assert len(title) > 0
            assert len(title.split()) <= 10


# ══════════════════════════════════════════════════════════════════════════════
# Export Format Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestExportFormats:
    """Tests for app.api.v1.exports format converters."""

    def setup_method(self):
        self.transcript = [
            {"start": 0.0, "end": 3.5, "text": "Hello world."},
            {"start": 3.5, "end": 8.0, "text": "This is a test sentence."},
            {"start": 8.0, "end": 12.5, "text": "Final sentence here."},
        ]

    def test_srt_format(self):
        from app.api.v1.exports import _to_srt
        srt = _to_srt(self.transcript)
        assert "1\n" in srt
        assert "00:00:00,000 --> 00:00:03,500" in srt
        assert "Hello world." in srt
        assert "2\n" in srt

    def test_vtt_format(self):
        from app.api.v1.exports import _to_vtt
        vtt = _to_vtt(self.transcript)
        assert vtt.startswith("WEBVTT")
        assert "00:00:00.000 --> 00:00:03.500" in vtt

    def test_txt_format(self):
        from app.api.v1.exports import _to_txt
        txt = _to_txt(self.transcript)
        assert "[00:00]" in txt
        assert "Hello world." in txt

    def test_txt_with_chapters(self):
        from app.api.v1.exports import _to_txt
        chapters = [
            {"title": "Introduction", "summary": "An intro.", "sentence_indices": [0, 1]},
            {"title": "Conclusion", "summary": "Wrap up.", "sentence_indices": [2]},
        ]
        txt = _to_txt(self.transcript, chapters)
        assert "Introduction" in txt
        assert "Conclusion" in txt

    def test_srt_empty(self):
        from app.api.v1.exports import _to_srt
        assert _to_srt([]) == ""

    def test_markdown_format(self):
        from app.api.v1.exports import _to_markdown
        fake_job = {
            "filename": "lecture_neural_nets.mp3",
            "chapters": [
                {"title": "Introduction to Backprop", "summary": "Covers gradient descent.", "start": 0.0, "end": 120.0}
            ],
            "transcript": [
                {"start": 5.0, "end": 10.0, "speaker": "Speaker 1", "text": "Welcome to neural networks lecture."}
            ]
        }
        md = _to_markdown(fake_job)
        assert "# lecture_neural_nets" in md
        assert "Introduction to Backprop" in md
        assert "Welcome to neural networks" in md
        assert "Speaker 1" in md


# ══════════════════════════════════════════════════════════════════════════════
# Highlight Clip Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestHighlightClip:
    """Tests for pipeline.highlight_clip content density ranking."""

    def test_content_density_ranking(self):
        from pipeline.highlight_clip import _content_density
        transcript = [
            {"text": "one two three four five six seven eight nine ten"},
            {"text": "short"},
        ]
        # Chapter with 10 words in 5 seconds = 2.0 w/s
        ch_dense = {"start": 0.0, "end": 5.0, "sentence_indices": [0]}
        # Chapter with 1 word in 5 seconds = 0.2 w/s
        ch_sparse = {"start": 5.0, "end": 10.0, "sentence_indices": [1]}

        assert _content_density(ch_dense, transcript) > _content_density(ch_sparse, transcript)

    def test_empty_chapters_returns_none(self):
        from pipeline.highlight_clip import generate_highlight_clip
        result = generate_highlight_clip("fake-id", [], [])
        assert result is None


# ══════════════════════════════════════════════════════════════════════════════
# Job Model Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestJobModel:
    """Tests for app.models.job document shape."""

    def test_new_job_doc_has_required_fields(self):
        from app.models.job import _new_job_doc
        doc = _new_job_doc("test-id", "audio.mp3", "original.mp3")
        assert doc["job_id"] == "test-id"
        assert doc["status"] == "queued"
        assert doc["error"] is None
        assert isinstance(doc["transcript"], list)
        assert isinstance(doc["chapters"], list)
        assert isinstance(doc["filler_timestamps"], list)
        assert isinstance(doc["dead_air_timestamps"], list)


# ══════════════════════════════════════════════════════════════════════════════
# Config Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestConfig:
    """Tests for app.core.config defaults."""

    def test_default_values(self):
        from app.core.config import settings
        assert settings.WHISPER_MODEL_SIZE in ("tiny", "base", "small", "medium", "large-v2")
        assert settings.MAX_UPLOAD_SIZE_MB > 0
        assert settings.MAX_DURATION_S > 0
        assert settings.JOB_TTL_DAYS > 0
        assert settings.HIGHLIGHT_DURATION_S > 0


# ══════════════════════════════════════════════════════════════════════════════
# QA Engine & Semantic Search Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestQAEngine:
    """Tests for pipeline.qa_engine."""

    def test_empty_transcript_returns_fallback(self):
        from pipeline.qa_engine import ask_recording
        res = ask_recording("What was the topic?", [])
        assert res["confidence"] == 0.0
        assert "no transcript" in res["answer"].lower()

    def test_ask_recording_finds_relevant_sentence(self):
        from pipeline.qa_engine import ask_recording
        transcript = [
            {"start": 0.0, "end": 4.0, "speaker": "Speaker 1", "text": "Today we discuss the launch date of product Phoenix."},
            {"start": 4.5, "end": 9.0, "speaker": "Speaker 2", "text": "The release date is scheduled for December 15th."},
            {"start": 9.5, "end": 14.0, "speaker": "Speaker 1", "text": "Great, make sure all tests pass before then."},
        ]
        res = ask_recording("When is the release date?", transcript)
        assert len(res["citations"]) > 0
        assert "December 15th" in res["answer"]
        assert res["confidence"] > 0.4
        assert res["citations"][0]["time_formatted"] == "00:04"

    def test_semantic_search_ranks_relevant_job(self):
        from pipeline.qa_engine import search_all_recordings
        jobs = [
            {
                "job_id": "job-1",
                "filename": "quantum_computing.mp3",
                "title": "Quantum Computing 101",
                "chapters": [{"title": "Qubits and Entanglement", "summary": "Covers superposition principles.", "start": 10.0}],
                "transcript": [{"start": 12.0, "speaker": "Dr. Smith", "text": "Qubits exist in a linear combination of states."}],
            },
            {
                "job_id": "job-2",
                "filename": "gardening_tips.mp3",
                "title": "Organic Gardening",
                "chapters": [{"title": "Soil preparation", "summary": "Composting and mulch.", "start": 0.0}],
                "transcript": [{"start": 5.0, "speaker": "Alice", "text": "Add organic compost to the topsoil."}],
            }
        ]
        results = search_all_recordings("quantum superposition", jobs)
        assert len(results) > 0
        assert results[0]["job_id"] == "job-1"


# ══════════════════════════════════════════════════════════════════════════════
# TextTiling Depth Score Tests
# ══════════════════════════════════════════════════════════════════════════════

class TestTextTiling:
    """Tests for TextTiling depth scoring in pipeline.segmentation."""

    def test_depth_scores_detects_valley(self):
        import numpy as np

        from pipeline.segmentation import _calculate_depth_scores
        # High, then dip in middle, then high
        sims = np.array([0.9, 0.85, 0.3, 0.88, 0.92])
        depths = _calculate_depth_scores(sims)
        # Valley at index 2 (sim=0.3) must have the highest depth score
        assert depths[2] > depths[0]
        assert depths[2] > depths[4]
        assert depths[2] > 0.5

