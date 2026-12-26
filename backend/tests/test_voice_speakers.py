"""Speaker labels by voice, with a stand-in for the voice model so that the tests need no download."""
import time
import wave

import numpy as np
import pytest
from app.api.v1 import routes
from app.core.storage import get_normalized_path
from app.main import app
from app.models.job import get_job
from fastapi.testclient import TestClient
from pipeline import speaker_tagger, voice_speakers

from tests.helpers import Person, make_recording, run_async

client = TestClient(app)
VOICES = {"a": 200.0, "b": 900.0, "c": 3000.0}


def write_wav(path, turns: list[tuple[str, float]]) -> list[dict]:
    """Each voice is a tone of its own pitch. Returns one sentence per turn."""
    path.parent.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(0)
    parts, sentences, at = [], [], 0.0
    for voice, seconds in turns:
        t = np.arange(int(seconds * 16000)) / 16000
        parts.append(np.sin(2 * np.pi * VOICES[voice] * t) * 8000 + rng.normal(0, 200, len(t)))
        sentences.append({"start": at, "end": at + seconds, "text": voice, "speaker": "Speaker 1"})
        at += seconds
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes(np.concatenate(parts).astype(np.int16).tobytes())
    return sentences


@pytest.fixture(autouse=True)
def fake_model(monkeypatch):
    def fake_voiceprint(samples):
        spectrum = np.abs(np.fft.rfft(samples[:6400], 6400))
        bands = np.add.reduceat(spectrum, np.arange(0, 3200, 100))
        return bands / np.linalg.norm(bands)

    monkeypatch.setattr(voice_speakers, "voiceprint", fake_voiceprint)
    monkeypatch.setattr(voice_speakers, "is_available", lambda: True)
    monkeypatch.setattr(routes, "voice_model_available", lambda: True)


def labels(sentences: list[dict]) -> list[str]:
    return [s["speaker"].removeprefix("Speaker ") for s in sentences]


def test_the_same_voice_gets_the_same_label_without_any_pauses(tmp_path):
    turns = [("a", 3), ("b", 2), ("a", 2), ("c", 4), ("b", 3), ("a", 2)]
    sentences = write_wav(tmp_path / "a.wav", turns)
    assert labels(voice_speakers.label_by_voice(sentences, tmp_path / "a.wav")) == ["1", "2", "1", "3", "2", "1"]


def test_short_sentences_join_a_voice_and_do_not_become_speakers(tmp_path):
    sentences = write_wav(tmp_path / "a.wav", [("a", 4), ("b", 4), ("a", 0.8), ("b", 0.8), ("b", 0.2)])
    assert labels(voice_speakers.label_by_voice(sentences, tmp_path / "a.wav")) == ["1", "2", "1", "2", "2"]


def test_a_long_pause_within_a_sentence_is_not_another_speaker(tmp_path):
    path = tmp_path / "a.wav"
    before, after = write_wav(path, [("a", 4), ("a", 4)])
    with wave.open(str(path), "rb") as wav:
        speech = wav.readframes(wav.getnframes())
    silence = np.random.default_rng(1).normal(0, 5, 12 * 16000).astype(np.int16).tobytes()
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes(speech + silence + speech)
    paused = {**after, "end": after["end"] + 14}
    assert labels(voice_speakers.label_by_voice([before, paused], path)) == ["1", "1"]


def test_a_known_number_of_speakers_is_respected(tmp_path):
    sentences = write_wav(tmp_path / "a.wav", [("a", 3), ("b", 3), ("c", 3)] * 2)
    assert len(set(labels(voice_speakers.label_by_voice(sentences, tmp_path / "a.wav", speakers=2)))) == 2
    assert len(set(labels(voice_speakers.label_by_voice(sentences, tmp_path / "a.wav", speakers=1)))) == 1


def test_one_person_and_sentences_past_the_end(tmp_path):
    sentences = write_wav(tmp_path / "a.wav", [("a", 3), ("a", 2)])
    sentences.append({"start": 900.0, "end": 903.0, "text": "?", "speaker": "Speaker 1"})
    assert labels(voice_speakers.label_by_voice(sentences, tmp_path / "a.wav")) == ["1", "1", "1"]


def test_log_mel_matches_the_expected_shape_and_has_no_offset():
    features = voice_speakers.log_mel(np.random.default_rng(0).normal(0, 1000, 32000).astype(np.float32))
    assert features.shape == (198, 80)
    assert np.abs(features.mean(axis=0)).max() < 1e-3


def test_new_recordings_use_voices_and_fall_back_to_pauses(tmp_path, monkeypatch):
    sentences = write_wav(tmp_path / "a.wav", [("a", 3), ("b", 3)])
    tagged, meta = speaker_tagger.diarize_speakers(sentences, audio_path=tmp_path / "a.wav")
    assert (labels(tagged), meta["mode"]) == (["1", "2"], "voice")

    (tmp_path / "broken.wav").write_bytes(b"RIFF")
    tagged, meta = speaker_tagger.diarize_speakers(sentences, audio_path=tmp_path / "broken.wav")
    assert (labels(tagged), meta["mode"]) == (["1", "1"], "speaker_turns")
    assert "guessed from pauses" in meta["notice"]

    monkeypatch.setattr(voice_speakers, "is_available", lambda: False)
    _, meta = speaker_tagger.diarize_speakers(sentences, audio_path=tmp_path / "a.wav")
    assert meta["mode"] == "speaker_turns"


def test_an_existing_recording_can_be_relabelled(tmp_path):
    me = Person("Dia")
    sentences = write_wav(tmp_path / "a.wav", [("a", 3), ("b", 3), ("a", 3)])
    job_id = make_recording(me, "Interview", sentences)
    path = f"/api/v1/jobs/{job_id}/speakers/detect"
    wav = get_normalized_path(job_id)
    try:
        write_wav(wav, [("a", 3), ("b", 3), ("a", 3)])
        assert client.get(path, headers=me.headers).json()["status"] == "idle"
        assert client.post(path, json={}, headers=Person("Nosy").headers).status_code == 404
        assert client.post(path, json={}, headers=me.headers).status_code == 202
        deadline = time.monotonic() + 20
        while client.get(path, headers=me.headers).json()["status"] == "running" and time.monotonic() < deadline:
            time.sleep(0.1)
        assert client.get(path, headers=me.headers).json()["status"] == "done"
        job = run_async(get_job(job_id))
        assert labels(job["transcript"]) == ["1", "2", "1"]
        assert (job["speakers"], job["diarization_mode"]) == (["Speaker 1", "Speaker 2"], "voice")
    finally:
        wav.unlink(missing_ok=True)
        if wav.parent.is_dir():
            wav.parent.rmdir()
