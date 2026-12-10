"""
EchoTag - Seed a complete, zero-blank-field multi-speaker podcast recording
with real synthesized multi-voice speech audio into MongoDB and backend/uploads/.
"""
from __future__ import annotations

import hashlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import wave
from datetime import UTC, datetime
from pathlib import Path

import pymongo

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
UPLOAD_DIR = BACKEND_DIR / "uploads"

JOB_ID = "podcast-neural-systems-ep48"
DEMO_USER_ID = "0e8e4489-18fb-4c40-b0f2-3daaa6fe396c"

TURNS = [
    {
        "speaker": "Elena Vance",
        "voice": "Microsoft Zira Desktop",
        "chapter": 0,
        "text": (
            "Welcome to Neural Systems Podcast episode 48. Today Marcus Chen and Doctor Soren Patel join me to unpack how edge voice AI pipelines break the one hundred fifty millisecond latency barrier."
        ),
    },
    {
        "speaker": "Marcus Chen",
        "voice": "Microsoft David Desktop",
        "chapter": 0,
        "text": (
            "Thanks Elena. Earlier voice platforms spent, like, two hundred milliseconds just streaming uncompressed audio frames across cloud gateways before automatic speech recognition even decoded the first word."
        ),
    },
    {
        "speaker": "Marcus Chen",
        "voice": "Microsoft David Desktop",
        "chapter": 1,
        "text": (
            "By normalizing audio directly to sixteen kilohertz mono WAV and caching INT8 quantized Faster Whisper models in memory, startup delays disappear completely."
        ),
    },
    {
        "speaker": "Dr. Soren Patel",
        "voice": "Microsoft Hazel Desktop",
        "chapter": 1,
        "text": (
            "Um, exactly. And pairing voice activity detection with adaptive TextTiling over MiniLM sentence embeddings reveals natural topic valleys across hour long podcasts."
        ),
    },
    {
        "speaker": "Elena Vance",
        "voice": "Microsoft Zira Desktop",
        "chapter": 2,
        "text": (
            "Plus detecting filler words and dead air spans longer than two seconds gives creators studio grade analytics while keeping private recordings isolated per tenant account."
        ),
    },
]


def _get_wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
        return frames / float(rate)


def _synth_turn(voice: str, text: str, out_wav: Path) -> None:
    safe_text = text.replace("'", "''")
    safe_voice = voice.replace("'", "''")
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        f"try {{ $s.SelectVoice('{safe_voice}') }} catch {{}}; "
        "$s.Rate = 0; "
        f"$s.SetOutputToWaveFile('{out_wav!s}'); "
        f"$s.Speak('{safe_text}'); "
        "$s.Dispose();"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_script],
        check=True,
        capture_output=True,
        text=True,
    )


def _make_silence_wav(duration_s: float, out_wav: Path) -> None:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg binary not found on PATH")
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=16000:cl=mono",
            "-t",
            f"{duration_s:.2f}",
            str(out_wav),
        ],
        check=True,
        capture_output=True,
    )


def build_and_seed() -> None:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg binary not found on PATH")

    job_dir = UPLOAD_DIR / JOB_ID
    job_dir.mkdir(parents=True, exist_ok=True)
    original_wav = job_dir / "original.wav"
    normalized_wav = job_dir / "normalized.wav"
    highlight_mp3 = job_dir / "highlight.mp3"

    transcript = []
    chapter_spans = {0: [], 1: [], 2: []}
    concat_parts: list[Path] = []
    dead_air_timestamps = []
    filler_timestamps = []

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        cursor = 0.0

        for idx, turn in enumerate(TURNS):
            raw_turn = tmp_dir / f"raw_{idx}.wav"
            norm_turn = tmp_dir / f"turn_{idx}.wav"
            _synth_turn(turn["voice"], turn["text"], raw_turn)
            subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(raw_turn), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(norm_turn)],
                check=True,
                capture_output=True,
            )
            dur = _get_wav_duration(norm_turn)
            start = round(cursor, 2)
            end = round(cursor + dur, 2)

            transcript.append({
                "start": start,
                "end": end,
                "speaker": turn["speaker"],
                "text": turn["text"],
            })
            chapter_spans[turn["chapter"]].append((idx, start, end))
            concat_parts.append(norm_turn)

            lower = turn["text"].lower()
            if "like," in lower or "um," in lower:
                filler_timestamps.append(round(start + min(3.2, dur * 0.25), 2))

            cursor = end

            # Insert a realistic 2.3s dead-air pause between chapter 1 & 2
            if idx == 3:
                silence_wav = tmp_dir / "silence_gap.wav"
                _make_silence_wav(2.3, silence_wav)
                concat_parts.append(silence_wav)
                dead_air_timestamps.append({"start": round(cursor, 2), "end": round(cursor + 2.3, 2)})
                cursor += 2.3

        concat_list = tmp_dir / "concat.txt"
        concat_list.write_text(
            "\n".join(f"file '{p.as_posix()}'" for p in concat_parts),
            encoding="utf-8",
        )
        subprocess.run(
            [ffmpeg_bin, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(original_wav)],
            check=True,
            capture_output=True,
        )
        shutil.copy2(original_wav, normalized_wav)

        # Extract real 12s highlight clip around chapter 1 key technical discussion
        hl_start = chapter_spans[1][0][1]
        hl_end = min(chapter_spans[1][-1][2], hl_start + 15.0)
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-ss",
                f"{hl_start:.2f}",
                "-to",
                f"{hl_end:.2f}",
                "-i",
                str(normalized_wav),
                "-c:a",
                "libmp3lame",
                "-q:a",
                "4",
                str(highlight_mp3),
            ],
            check=True,
            capture_output=True,
        )

    total_duration = round(_get_wav_duration(normalized_wav), 2)
    file_hash = hashlib.sha256(original_wav.read_bytes()).hexdigest()

    chapters = [
        {
            "start": chapter_spans[0][0][1],
            "end": chapter_spans[0][-1][2],
            "title": "Breaking the 150ms Voice AI Latency Barrier",
            "summary": "Elena Vance and Marcus Chen analyze why cloud round-trips degraded legacy conversational agents and how local edge inference eliminates jitter.",
            "sentence_indices": [i for i, _, _ in chapter_spans[0]],
        },
        {
            "start": chapter_spans[1][0][1],
            "end": chapter_spans[1][-1][2],
            "title": "INT8 Faster-Whisper Caching & Adaptive TextTiling",
            "summary": "Deep dive into 16kHz PCM normalization, module-level Whisper weight caching, and sliding-window MiniLM topic valley segmentation.",
            "sentence_indices": [i for i, _, _ in chapter_spans[1]],
        },
        {
            "start": chapter_spans[2][0][1],
            "end": chapter_spans[2][-1][2],
            "title": "Speech Fluency Analytics & Multi-Tenant Isolation",
            "summary": "Quantifying hesitation markers, dead air spans exceeding two seconds, and tenant-isolated collaborative sharing tokens.",
            "sentence_indices": [i for i, _, _ in chapter_spans[2]],
        },
    ]

    doc = {
        "job_id": JOB_ID,
        "filename": "Voice_AI_Distributed_Edge_Intelligence_Ep48.wav",
        "title": "Voice AI & Distributed Edge Intelligence (Playable Studio Podcast)",
        "subtitle": "Neural Systems Podcast #48 • Elena Vance, Marcus Chen & Dr. Soren Patel",
        "category": "Podcasts",
        "summary": (
            "An executive roundtable examining low-latency edge ASR pipelines, INT8 Faster-Whisper model caching, "
            "adaptive TextTiling semantic chaptering with MiniLM embeddings, and studio fluency analytics."
        ),
        "cover_art": "/podcast-cover-edge-ai.svg",
        "model_version": "Whisper Small (INT8) • DistilBART CNN",
        "sample_rate": "16kHz Mono (ASR Normalized)",
        "speakers_count": 3,
        "speakers": ["Elena Vance", "Marcus Chen", "Dr. Soren Patel"],
        "highlight_clip": {
            "start_time": hl_start,
            "end_time": hl_end,
            "title": "INT8 Whisper Caching & TextTiling Topic Valleys",
        },
        "duration": total_duration,
        "original_path": "original.wav",
        "file_hash": file_hash,
        "user_id": DEMO_USER_ID,
        "upload_time": datetime.now(UTC),
        "status": "done",
        "failed_stage": None,
        "error": None,
        "transcript": transcript,
        "chapters": chapters,
        "filler_timestamps": filler_timestamps,
        "dead_air_timestamps": dead_air_timestamps,
        "highlight_clip_path": "highlight.mp3",
        "speaker_map": {
            "Speaker 1": "Elena Vance",
            "Speaker 2": "Marcus Chen",
            "Speaker 3": "Dr. Soren Patel",
        },
        "language": "en",
        "language_probability": 0.99,
        "playback_position": round(total_duration * 0.28, 2),
        "options": {
            "whisper_model": "small",
            "enable_diarization": True,
            "enable_speaker_turns": True,
            "enable_chaptering": True,
            "enable_fillers": True,
            "task": "transcribe",
        },
        "tags": ["Podcasts", "Artificial Intelligence", "Engineering", "Systems", "Product"],
        "action_items": [
            {
                "id": "act-pod-1",
                "task": "Benchmark INT8 cached Whisper cold-start latency across 16kHz normalized streams",
                "owner": "Marcus Chen",
                "completed": True,
                "done": True,
            },
            {
                "id": "act-pod-2",
                "task": "Tune TextTiling 25th-percentile similarity threshold on multi-host episodes",
                "owner": "Dr. Soren Patel",
                "completed": False,
                "done": False,
            },
            {
                "id": "act-pod-3",
                "task": "Distribute read-only cryptographic share link to Neural Systems editorial team",
                "owner": "Elena Vance",
                "completed": False,
                "done": False,
            },
        ],
        "share_token": f"neural-ep48-{secrets.token_hex(6)}",
    }

    from pipeline.study_generator import generate_study_guide
    doc["study_guide"] = generate_study_guide(doc)

    client = pymongo.MongoClient("mongodb://localhost:27017")
    db = client["echotag"]
    db["jobs"].replace_one({"job_id": JOB_ID}, doc, upsert=True)
    print(f"Seeded job '{JOB_ID}' ({total_duration}s, {len(transcript)} segments, {len(chapters)} chapters) for user {DEMO_USER_ID}")


if __name__ == "__main__":
    if sys.platform != "win32":
        print("Warning: Windows System.Speech synthesis requires Windows.")
    build_and_seed()
