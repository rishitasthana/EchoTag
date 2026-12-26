"""Long recordings: transcription in parts, bounded-memory silence detection, and link length checks."""
import wave
from types import SimpleNamespace

import librosa
import numpy as np
import pytest
from app.core import storage
from app.core.config import settings
from fastapi import HTTPException
from pipeline import dead_air, segmentation, transcription

RATE = 16000


def _write_wav(path, samples):
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes((np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes())


def _speech_like(seconds, quiet=()):
    y = np.random.default_rng(0).normal(0, 0.2, int(seconds * RATE))
    for start, end in quiet:
        y[int(start * RATE): int(end * RATE)] *= 0.0005
    return y


class _FakeModel:
    """Returns one segment covering each piece of audio it is given."""

    def __init__(self):
        self.calls = []

    def transcribe(self, audio, **kwargs):
        self.calls.append((audio, kwargs))
        end = len(audio) / RATE if isinstance(audio, np.ndarray) else 1.0
        word = SimpleNamespace(start=0.5, end=1.0, word="hi")
        seg = SimpleNamespace(start=0.0, end=end, text="hi", words=[word])
        return iter([seg]), SimpleNamespace(language="fr", language_probability=0.9)


def test_long_recording_is_transcribed_in_parts_up_to_the_end(tmp_path, monkeypatch):
    monkeypatch.setattr(transcription, "PART_S", 20)
    monkeypatch.setattr(transcription, "CUT_SEARCH_S", 5)
    model = _FakeModel()
    monkeypatch.setattr(transcription, "get_whisper_model", lambda _size=None: model)
    path = tmp_path / "long.wav"
    _write_wav(path, _speech_like(50, quiet=[(17, 18), (33, 34)]))

    progress = []
    result = transcription.transcribe(str(path), on_progress=progress.append)

    starts = [s["start"] for s in result.segments]
    ends = [s["end"] for s in result.segments]
    assert starts[0] == 0
    assert starts[1:] == ends[:-1], "no gap or overlap between parts"
    assert ends[-1] == pytest.approx(50, abs=0.01)
    assert 17 <= starts[1] <= 18 and 33 <= starts[2] <= 34, "cut in the pauses"
    assert result.words[1]["start"] == pytest.approx(starts[1] + 0.5, abs=0.002)
    assert progress == sorted(progress) and progress[-1] == pytest.approx(1)
    assert [c[1]["language"] for c in model.calls][1:] == ["fr", "fr"]


def test_short_recording_is_passed_whole(tmp_path, monkeypatch):
    model = _FakeModel()
    monkeypatch.setattr(transcription, "get_whisper_model", lambda _size=None: model)
    path = tmp_path / "short.wav"
    _write_wav(path, _speech_like(3))
    transcription.transcribe(str(path))
    assert [c[0] for c in model.calls] == [str(path)]


def test_silence_detection_in_blocks_matches_librosa(tmp_path, monkeypatch):
    monkeypatch.setattr(dead_air, "_BLOCK_FRAMES", 37)
    path = tmp_path / "gaps.wav"
    _write_wav(path, _speech_like(30.3, quiet=[(0, 2.5), (9, 12), (27.9, 30.3)]))
    y, _ = librosa.load(str(path), sr=None, mono=True)
    expected = librosa.effects.split(y, top_db=settings.SILENCE_THRESHOLD_DB, frame_length=2048, hop_length=512)
    intervals, total, rate = dead_air._split_non_silent(path)
    assert (total, rate) == (len(y), RATE)
    np.testing.assert_array_equal(intervals, expected)
    assert len(dead_air.detect_dead_air(path)) == 3


def test_long_recording_gets_a_readable_number_of_chapters(monkeypatch):
    class _Model:
        def encode(self, texts, **_):
            return np.random.default_rng(1).normal(size=(len(texts), 16)).astype(np.float32)

    monkeypatch.setattr(segmentation, "_get_model", _Model)
    sentences = [{"start": i * 3.0, "end": i * 3.0 + 3, "text": f"s{i}"} for i in range(3000)]
    chapters = segmentation.segment(sentences)
    assert 5 < len(chapters) <= 60
    assert chapters[0]["start"] == 0 and chapters[-1]["end"] == 9000


@pytest.mark.parametrize(
    ("info", "message"),
    [({"duration": 20000}, "5 h 33 min"), ({"is_live": True}, "live stream")],
)
def test_link_is_refused_before_downloading(tmp_path, monkeypatch, info, message):
    import asyncio

    import yt_dlp

    class _FakeYdl:
        def __init__(self, opts):
            self.opts = opts

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def extract_info(self, _url, download):
            self.opts["match_filter"](info, incomplete=False)
            raise AssertionError("should not download")

    monkeypatch.setattr(yt_dlp, "YoutubeDL", _FakeYdl)
    monkeypatch.setattr(storage, "validate_safe_remote_url", lambda _url: None)
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(storage.save_remote_url("https://youtu.be/x", "job"))
    assert caught.value.status_code == 422
    assert message in caught.value.detail


def test_failed_video_link_says_why(tmp_path, monkeypatch):
    import asyncio

    import yt_dlp

    class _Unavailable:
        def __init__(self, _opts):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def extract_info(self, _url, download):
            raise yt_dlp.utils.DownloadError("ERROR: [youtube] x: This video is private")

    monkeypatch.setattr(yt_dlp, "YoutubeDL", _Unavailable)
    monkeypatch.setattr(storage, "validate_safe_remote_url", lambda _url: None)
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(storage.save_remote_url("https://youtu.be/x", "job"))
    assert caught.value.status_code == 400
    assert "This video is private" in caught.value.detail


def test_retry_clears_the_earlier_error_and_progress():
    import asyncio

    from app.models.job import (
        create_job,
        delete_job,
        get_job,
        update_job_status,
        update_transcription_progress,
    )

    async def _run():
        job_id = await create_job(filename="retry.mp3")
        try:
            await update_transcription_progress(job_id, 0.5)
            await update_job_status(job_id, "failed", error="Stopped", failed_stage="transcription")
            assert (await get_job(job_id))["error"] == "Stopped"
            await update_job_status(job_id, "queued")
            job = await get_job(job_id)
            assert (job["error"], job["failed_stage"], job["transcription_progress"]) == (None, None, None)
        finally:
            await delete_job(job_id)

    asyncio.run(_run())
