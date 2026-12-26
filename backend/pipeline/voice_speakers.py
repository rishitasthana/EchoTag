"""
EchoTag — Who said what, recognised by voice.

  1. Each sentence's audio becomes a voiceprint: a vector from a speaker recognition network
     (WeSpeaker CAM++, trained on VoxCeleb), where the same voice gives nearby vectors.
  2. Hierarchical clustering groups the voiceprints, so the number of speakers isn't needed in advance.
  3. Every sentence, including ones too short to cluster, goes to the closest group.

Everything runs on the CPU and stays on this computer. The network is a 29 MB file that
`python -m scripts.download_speaker_model` fetches. A sentence gets one speaker, so when two people talk
within the same sentence, the label is the one who is heard most.
"""
from __future__ import annotations

import wave
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from app.core.config import settings

RATE = 16000
MAX_CLIP_S = 5.0            # more audio of the same sentence hardly changes its voiceprint
MAX_SENTENCE_S = 60.0       # a sentence around a long pause can last minutes, so read only its start
BLOCK = RATE // 10          # loudness is measured per 0.1 s
QUIET_SHARE = 0.1           # blocks below this share of the sentence's loud parts are pauses
MIN_CLUSTER_CLIP_S = 1.5    # shorter clips give unreliable voiceprints, so they don't form groups
MIN_CLIP_S = 0.4            # shorter still: use the speaker of the sentence before
MAX_CLUSTERED = 2000        # clustering compares every pair, so a long recording is sampled evenly
SAME_VOICE_DISTANCE = 0.6   # average cosine distance up to which two groups are the same voice. In tests 0.55 to 0.65 all worked
MIN_SPEAKER_SHARE = 0.03    # smaller groups are usually laughter, music or a noisy sentence


def is_available() -> bool:
    return Path(settings.SPEAKER_MODEL_PATH).is_file()


@lru_cache(maxsize=1)
def _session():
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    return onnxruntime.InferenceSession(
        str(settings.SPEAKER_MODEL_PATH), sess_options=options, providers=["CPUExecutionProvider"]
    )


# ── Voiceprints ───────────────────────────────────────────────────────────────

@lru_cache(maxsize=1)
def _mel_filters() -> np.ndarray:
    """80 triangular filters spaced evenly on the mel scale from 20 Hz to 8 kHz, for a 512-point FFT."""
    def mel(hz):
        return 1127.0 * np.log(1.0 + np.asarray(hz) / 700.0)

    edges = np.linspace(mel(20.0), mel(RATE / 2), 82)
    bins = mel(np.arange(256) * RATE / 512)
    left, centre, right = edges[:-2, None], edges[1:-1, None], edges[2:, None]
    rising = (bins - left) / (centre - left)
    falling = (right - bins) / (right - centre)
    return np.maximum(0.0, np.minimum(rising, falling)).astype(np.float32)


def log_mel(samples: np.ndarray) -> np.ndarray:
    """
    Log mel energies for each 10 ms, computed the way the network was trained (Kaldi's filter bank with
    a Hamming window) and with the clip's average removed, which cancels out the microphone.
    `samples` are 16-bit values as floats.
    """
    size, step = 400, 160
    count = 1 + (len(samples) - size) // step
    frames = np.lib.stride_tricks.sliding_window_view(samples, size)[::step][:count].astype(np.float32)
    frames = frames - frames.mean(axis=1, keepdims=True)
    previous = np.concatenate([frames[:, :1], frames[:, :-1]], axis=1)
    frames = (frames - 0.97 * previous) * np.hamming(size).astype(np.float32)
    power = np.abs(np.fft.rfft(frames, 512, axis=1))[:, :256] ** 2
    energies = np.log(np.maximum(power @ _mel_filters().T, np.finfo(np.float32).eps))
    return (energies - energies.mean(axis=0)).astype(np.float32)


def voiceprint(samples: np.ndarray) -> np.ndarray:
    session = _session()
    output = session.run(None, {session.get_inputs()[0].name: log_mel(samples)[None]})[0][0]
    return output / (np.linalg.norm(output) or 1.0)


def _read_clip(wav: wave.Wave_read, start: float, end: float) -> np.ndarray:
    """
    The speech in the middle of the sentence, where a neighbour's voice is least likely to be heard.
    Pauses are left out: a voiceprint of silence looks like another person.
    """
    wav.setpos(min(max(0, int(start * RATE)), wav.getnframes()))
    seconds = min(end - start, MAX_SENTENCE_S)
    samples = np.frombuffer(wav.readframes(int(seconds * RATE)), dtype=np.int16).astype(np.float32)
    blocks = samples[: len(samples) // BLOCK * BLOCK].reshape(-1, BLOCK)
    if len(blocks):
        loudness = np.sqrt((blocks ** 2).mean(axis=1))
        samples = blocks[loudness > QUIET_SHARE * np.percentile(loudness, 90)].ravel()
    spare = max(0, len(samples) - int(MAX_CLIP_S * RATE)) // 2
    return samples[spare: len(samples) - spare]


# ── Groups ────────────────────────────────────────────────────────────────────

def cluster_voices(voiceprints: np.ndarray, weights: np.ndarray, speakers: int | None = None) -> np.ndarray:
    """
    Return one centre per speaker. `weights` are the clip lengths. `speakers` fixes the number of groups;
    otherwise groups are joined while their average distance is within SAME_VOICE_DISTANCE.
    """
    from scipy.cluster.hierarchy import fcluster, linkage

    if len(voiceprints) == 1:
        return voiceprints
    tree = linkage(voiceprints, method="average", metric="cosine")
    if speakers:
        # Cutting the tree into exactly N groups often splits off single odd clips, so cut it finer
        # until N groups are large enough to be real people.
        for groups in range(speakers, min(len(voiceprints), speakers + 30) + 1):
            labels = fcluster(tree, t=groups, criterion="maxclust")
            sizes = np.array([weights[labels == g].sum() for g in np.unique(labels)])
            if (sizes >= MIN_SPEAKER_SHARE * weights.sum()).sum() >= speakers:
                break
    else:
        labels = fcluster(tree, t=SAME_VOICE_DISTANCE, criterion="distance")
    ids = np.unique(labels)
    sizes = np.array([weights[labels == g].sum() for g in ids])
    order = np.argsort(-sizes, kind="stable")
    if speakers:
        keep = order[:speakers]
    else:
        keep = [i for i in order if sizes[i] >= MIN_SPEAKER_SHARE * weights.sum()] or order[:1]
    centres = np.stack([
        np.average(voiceprints[labels == ids[i]], axis=0, weights=weights[labels == ids[i]]) for i in keep
    ])
    return centres / np.linalg.norm(centres, axis=1, keepdims=True)


def label_by_voice(
    sentences: list[dict[str, Any]],
    wav_path: str | Path,
    speakers: int | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> list[dict[str, Any]]:
    """Return copies of the sentences with "Speaker 1", "Speaker 2"… in order of first appearance."""
    prints: list[np.ndarray | None] = []
    lengths = np.zeros(len(sentences), dtype=np.float32)
    with wave.open(str(wav_path), "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("Speaker recognition needs a 16 kHz mono 16-bit WAV file.")
        for i, sentence in enumerate(sentences):
            clip = _read_clip(wav, float(sentence["start"]), float(sentence["end"]))
            lengths[i] = len(clip) / RATE
            prints.append(voiceprint(clip) if lengths[i] >= MIN_CLIP_S else None)
            if on_progress and i % 25 == 0:
                on_progress(i / len(sentences))

    usable = [i for i, p in enumerate(prints) if p is not None]
    if not usable:
        return [{**s, "speaker": "Speaker 1"} for s in sentences]
    reliable = [i for i in usable if lengths[i] >= MIN_CLUSTER_CLIP_S] or usable
    if len(reliable) > MAX_CLUSTERED:
        reliable = [reliable[i * len(reliable) // MAX_CLUSTERED] for i in range(MAX_CLUSTERED)]
    centres = cluster_voices(np.stack([prints[i] for i in reliable]), lengths[reliable], speakers)

    names: dict[int, str] = {}
    labelled: list[dict[str, Any]] = []
    current: int | None = None
    first = int(np.argmax(centres @ prints[usable[0]]))
    for sentence, vector in zip(sentences, prints, strict=True):
        if vector is not None:
            current = int(np.argmax(centres @ vector))
        elif current is None:
            current = first
        labelled.append({**sentence, "speaker": names.setdefault(current, f"Speaker {len(names) + 1}")})
    return labelled
