"""
EchoTag QA Verification — Deterministic Test Fixture & Ground-Truth Generator (Part 1B).

TTS resolution order:
  1. piper (CLI)
  2. espeak-ng / espeak (CLI)
  3. pyttsx3 / Windows SAPI5 (with multi-voice selection)
  4. edge-tts (requires internet; used optionally for Hindi/Tamil)

Generates all speech, video, and edge-case fixtures under `verification/fixtures/`
and writes exact ground-truth boundaries, text, PII, and turn logs into
`verification/fixtures/manifest.json`.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import struct
import subprocess
import wave
from pathlib import Path

from verification.verify_lib import FIXTURES_DIR

TOPIC_SEGMENTS = [
    {
        "id": "topic_1",
        "title": "Photosynthesis and Chloroplasts",
        "color": "#102a43",
        "text": (
            "Photosynthesis is the biochemical process by which green plants convert sunlight into stored chemical energy. "
            "Inside leaf cells, specialized organelles called chloroplasts contain chlorophyll molecules that absorb red and blue wavelengths. "
            "During the light-dependent reactions across thylakoid membranes, water molecules split and release oxygen gas while generating adenosine triphosphate. "
            "Next, in the Calvin cycle within the stroma, ribulose bisphosphate carboxylase fixes carbon dioxide into stable three-carbon sugars. "
            "Without chlorophyll and photosynthetic carbon fixation, aquatic phytoplankton and terrestrial forests could never sustain global food webs."
        ),
    },
    {
        "id": "topic_2",
        "title": "TCP Congestion Control",
        "color": "#064e3b",
        "text": (
            "Transmission Control Protocol manages packet transmission across congested internet routers using dynamic congestion windows. "
            "A sender starts with slow start, doubling the congestion window each round-trip time until reaching a threshold or detecting packet loss. "
            "During congestion avoidance, additive increase raises the throughput gently while multiplicative decrease halves the sending rate after timeouts or triple duplicate acknowledgments. "
            "Modern operating systems also use Bottleneck Bandwidth and Round-trip propagation time algorithms to avoid bufferbloat in deep router queues. "
            "Well-tuned congestion control prevents network collapse while maintaining fair bandwidth sharing among competing flows."
        ),
    },
    {
        "id": "topic_3",
        "title": "Medieval Maritime Trade Routes",
        "color": "#78350f",
        "text": (
            "During the thirteenth and fourteenth centuries, overland caravans along the Silk Road intersected vibrant maritime spice routes across the Indian Ocean. "
            "Merchant dhows relied on predictable seasonal monsoon winds to sail reliably between Gujarat, Hormuz, Malabar, and Malacca harbors. "
            "Venetian and Genoese galleys distributed black pepper, silk bolts, porcelain bowls, and cobalt glass across Mediterranean port cities. "
            "Double-entry bookkeeping, maritime insurance contracts, and bills of exchange emerged in Italian trading republics to manage cross-border commercial risk. "
            "Navigational compasses and astrolabes transformed long-distance shipping from coastal hopping into charted oceanic commerce."
        ),
    },
    {
        "id": "topic_4",
        "title": "Marathon Physiological Pacing",
        "color": "#3b0764",
        "text": (
            "Endurance runners preparing for a forty-two kilometer marathon must balance aerobic base mileage with disciplined race-day carbohydrate fueling. "
            "At paces near the lactate threshold, skeletal muscles oxidize glycogen rapidly while clearing blood lactate without exponential fatigue accumulation. "
            "Starting too aggressively in the opening kilometers accelerates liver glycogen depletion and forces metabolic reliance on slower fatty acid oxidation after kilometer thirty. "
            "Consistent negative splits, scheduled electrolyte hydration, and carbon-plated running footwear lower oxygen cost across flat road courses. "
            "Structured recovery sleep rebuilds micro-torn muscle fibers and maximizes supercompensation before taper week."
        ),
    },
]

MEETING_TURNS = [
    ("female", "Good morning team. Let us finalize the Q4 infrastructure migration plan today."),
    ("male", "Agreed. First question: have we chosen between Memcached and Redis Sentinel for session caching?"),
    ("female", "We decided to migrate the cache layer to Redis Sentinel on Monday after reviewing failover latency."),
    ("male", "Sounds solid. What about our compliance audit deliverables and database benchmarks?"),
    ("female", "Priya will send the compliance report by Friday afternoon for external sign-off."),
    ("male", "I also confirm Jordan will benchmark the read replica latency before Wednesday noon."),
    ("female", "Great. For client escalation contact, please email priya.sharma@example.org or call 415-555-0192 to reach Dr. Vikram Mehta."),
]

PODCAST_QUOTES = [
    "Latency is the silent tax on every distributed conversation.",
    "Open benchmarks outlast marketing claims every single decade.",
    "Small cohesive teams ship clearer software than sprawling committees.",
]

PODCAST_SCRIPT = (
    "Welcome back to Systems Unpacked, Episode forty-nine, where we examine ChromatinX, QuorumMesh, and AcousticPulse telemetry in production. "
    + f"{PODCAST_QUOTES[0]} "
    + "When operators neglect cold-start tails, microservices spend more cycles retrying than computing. "
    + f"{PODCAST_QUOTES[1]} "
    + "Our testing team audited three speech stacks using ChromatinX adapters and QuorumMesh routing tables. "
    + f"{PODCAST_QUOTES[2]} "
    + "Thanks for listening to AcousticPulse Radio and tune in next week."
)


def _wav_duration_s(wav_path: Path) -> float:
    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
        return frames / float(max(1, rate))


def _normalize_to_16k_mono_wav(src: Path, dest: Path) -> None:
    cmd = [
        "ffmpeg", "-y", "-i", str(src),
        "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le",
        str(dest),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not dest.exists():
        raise RuntimeError(f"ffmpeg normalize failed for {src}: {proc.stderr[-300:]}")


def _make_silence_wav(dest: Path, duration_s: float) -> None:
    cmd = [
        "ffmpeg", "-y", "-f", "lavfi",
        "-i", "anullsrc=r=16000:cl=mono",
        "-t", f"{duration_s:.3f}",
        "-c:a", "pcm_s16le",
        str(dest),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg silence failed: {proc.stderr[-300:]}")


def _concat_wavs_with_pauses(parts: list[Path], pause_s: float, dest: Path) -> list[tuple[float, float]]:
    """Concatenate wav segments with `pause_s` silence between segments; return exact [(start, end)]."""
    tmp_dir = dest.parent / "_tmp_concat"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    pause_wav = tmp_dir / "pause.wav"
    _make_silence_wav(pause_wav, pause_s)

    concat_list: list[Path] = []
    spans: list[tuple[float, float]] = []
    cursor = 0.0
    for idx, p in enumerate(parts):
        dur = _wav_duration_s(p)
        spans.append((round(cursor, 3), round(cursor + dur, 3)))
        concat_list.append(p)
        cursor += dur
        if idx < len(parts) - 1:
            concat_list.append(pause_wav)
            cursor += pause_s

    list_file = tmp_dir / "list.txt"
    list_file.write_text(
        "\n".join(f"file '{c.resolve().as_posix()}'" for c in concat_list),
        encoding="utf-8",
    )
    cmd = [
        "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(dest),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    if proc.returncode != 0 or not dest.exists():
        raise RuntimeError(f"ffmpeg concat failed: {proc.stderr[-300:]}")
    return spans


def _detect_tts_engine() -> dict:
    """Discover best available TTS backend in exact requested priority order."""
    if shutil.which("piper"):
        return {"engine": "piper"}
    if shutil.which("espeak-ng") or shutil.which("espeak"):
        return {"engine": "espeak-ng" if shutil.which("espeak-ng") else "espeak"}
    try:
        import pyttsx3

        engine = pyttsx3.init()
        voices = engine.getProperty("voices") or []
        voice_info = [{"id": v.id, "name": getattr(v, "name", str(v.id))} for v in voices]
        engine.stop()
        if voice_info:
            return {"engine": "pyttsx3", "voices": voice_info}
    except Exception:  # noqa: BLE001
        pass
    return {"engine": "edge_tts"}


def _synthesize_text_to_wav(text: str, dest_wav: Path, *, voice_hint: str = "default", tts_info: dict) -> str:
    """Render `text` into 16kHz mono PCM WAV via discovered TTS engine."""
    raw_out = dest_wav.with_suffix(".raw.wav")
    eng = tts_info["engine"]

    if eng == "piper":
        proc = subprocess.run(["piper", "--output_file", str(raw_out)], input=text, text=True, capture_output=True)
        if proc.returncode == 0 and raw_out.exists():
            _normalize_to_16k_mono_wav(raw_out, dest_wav)
            raw_out.unlink(missing_ok=True)
            return "piper"

    if eng in ("espeak-ng", "espeak"):
        proc = subprocess.run([eng, "-w", str(raw_out), text], capture_output=True, text=True)
        if proc.returncode == 0 and raw_out.exists():
            _normalize_to_16k_mono_wav(raw_out, dest_wav)
            raw_out.unlink(missing_ok=True)
            return eng

    if eng == "pyttsx3":
        import pyttsx3

        e = pyttsx3.init()
        voices = tts_info.get("voices") or []
        chosen_id = voices[0]["id"] if voices else None
        if voice_hint == "female":
            for v in voices:
                if any(k in v["name"].lower() for k in ("zira", "hazel", "susan", "heera")):
                    chosen_id = v["id"]
                    break
        elif voice_hint == "male":
            for v in voices:
                if any(k in v["name"].lower() for k in ("david", "mark", "george", "ravi")):
                    chosen_id = v["id"]
                    break
        if chosen_id:
            e.setProperty("voice", chosen_id)
        e.setProperty("rate", 162)
        e.save_to_file(text, str(raw_out))
        e.runAndWait()
        e.stop()
        if raw_out.exists() and raw_out.stat().st_size > 100:
            _normalize_to_16k_mono_wav(raw_out, dest_wav)
            raw_out.unlink(missing_ok=True)
            return "pyttsx3_sapi5"

    # Optional edge-tts fallback (e.g. multilingual Hindi/Tamil)
    import edge_tts

    voice_name = {
        "hindi": "hi-IN-SwaraNeural",
        "tamil": "ta-IN-PallaviNeural",
        "female": "en-US-AriaNeural",
        "male": "en-US-GuyNeural",
    }.get(voice_hint, "en-US-AndrewNeural")
    mp3_tmp = dest_wav.with_suffix(".edge.mp3")

    async def _run_edge():
        comm = edge_tts.Communicate(text, voice_name)
        await comm.save(str(mp3_tmp))

    asyncio.run(_run_edge())
    _normalize_to_16k_mono_wav(mp3_tmp, dest_wav)
    mp3_tmp.unlink(missing_ok=True)
    return f"edge_tts:{voice_name}"


def _build_topic_video(audio_wav: Path, spans: list[tuple[float, float]], dest_mp4: Path) -> None:
    """Create a multi-chapter MP4 whose colored slides & text change at exact topic boundaries."""
    tmp_dir = dest_mp4.parent / "_tmp_vid"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    total_dur = _wav_duration_s(audio_wav)

    slide_files: list[Path] = []
    for idx, topic in enumerate(TOPIC_SEGMENTS):
        t_start = spans[idx][0] if idx == 0 else spans[idx - 1][1]
        t_end = spans[idx][1] if idx < len(TOPIC_SEGMENTS) - 1 else total_dur
        seg_dur = max(1.0, t_end - t_start)
        seg_mp4 = tmp_dir / f"slide_{idx}.mp4"
        label = topic["title"].replace(":", " ").replace("'", "")
        vf = (
            f"drawtext=text='TOPIC {idx + 1}\\: {label}':"
            f"fontcolor=white:fontsize=36:x=(w-text_w)/2:y=(h-text_h)/2"
        )
        cmd = [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", f"color=c={topic['color']}:s=640x360:r=10:d={seg_dur:.3f}",
            "-vf", vf,
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
            str(seg_mp4),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not seg_mp4.exists():
            # Clean fallback without drawtext in case fontconfig fails on Windows
            cmd_fb = [
                "ffmpeg", "-y",
                "-f", "lavfi", "-i", f"color=c={topic['color']}:s=640x360:r=10:d={seg_dur:.3f}",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                str(seg_mp4),
            ]
            subprocess.run(cmd_fb, capture_output=True, text=True, check=True)
        slide_files.append(seg_mp4)

    list_file = tmp_dir / "vlist.txt"
    list_file.write_text(
        "\n".join(f"file '{s.resolve().as_posix()}'" for s in slide_files),
        encoding="utf-8",
    )
    cmd_mux = [
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-i", str(audio_wav),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "96k",
        "-shortest", str(dest_mp4),
    ]
    proc_mux = subprocess.run(cmd_mux, capture_output=True, text=True, check=False)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    if proc_mux.returncode != 0 or not dest_mp4.exists():
        raise RuntimeError(f"ffmpeg video mux failed: {proc_mux.stderr[-300:]}")


def generate_all_fixtures(*, force: bool = False) -> dict:
    """Generate all Part 1B fixtures and return loaded `manifest.json`."""
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = FIXTURES_DIR / "manifest.json"
    if manifest_path.exists() and not force:
        try:
            existing = json.loads(manifest_path.read_text(encoding="utf-8"))
            if existing.get("complete") and (FIXTURES_DIR / "english_4topics.wav").exists():
                return existing
        except Exception:  # noqa: BLE001
            pass

    tts_info = _detect_tts_engine()
    print(f"[fixtures] Detected TTS backend: {tts_info['engine']}")

    # 1. 4-Topic English Audio (~3 mins) with exact boundaries
    topic_wavs: list[Path] = []
    for t in TOPIC_SEGMENTS:
        out_p = FIXTURES_DIR / f"_{t['id']}.wav"
        _synthesize_text_to_wav(t["text"], out_p, voice_hint="male", tts_info=tts_info)
        topic_wavs.append(out_p)
    eng_wav = FIXTURES_DIR / "english_4topics.wav"
    eng_spans = _concat_wavs_with_pauses(topic_wavs, pause_s=1.5, dest=eng_wav)
    for p in topic_wavs:
        p.unlink(missing_ok=True)

    # 2. Multi-topic Video synced to topic boundaries
    eng_mp4 = FIXTURES_DIR / "english_4topics.mp4"
    _build_topic_video(eng_wav, eng_spans, eng_mp4)

    # 3. Alternating 2-Voice Meeting Audio
    turn_wavs: list[Path] = []
    for idx, (vhint, text) in enumerate(MEETING_TURNS):
        tp = FIXTURES_DIR / f"_turn_{idx}.wav"
        _synthesize_text_to_wav(text, tp, voice_hint=vhint, tts_info=tts_info)
        turn_wavs.append(tp)
    meeting_wav = FIXTURES_DIR / "meeting_2voices.wav"
    meeting_spans = _concat_wavs_with_pauses(turn_wavs, pause_s=1.8, dest=meeting_wav)
    for p in turn_wavs:
        p.unlink(missing_ok=True)

    # 4. Podcast Quotes + Custom Vocabulary Clip
    podcast_wav = FIXTURES_DIR / "podcast_quotes.wav"
    _synthesize_text_to_wav(PODCAST_SCRIPT, podcast_wav, voice_hint="female", tts_info=tts_info)

    # 5. Optional Hindi & Tamil Clips (check edge-tts / local multilingual voices)
    multilingual: dict[str, dict] = {}
    for lang, sample_txt in (
        ("hindi", "नमस्ते। आज हम वितरित प्रणाली, नेटवर्क विलंबता और ध्वनि विश्लेषण पर चर्चा कर रहे हैं।"),
        ("tamil", "வணக்கம். இன்று நாம் ஒலி பகுப்பாய்வு மற்றும் கணினி வலைப்பின்னல் பற்றி பேசுகிறோம்."),
    ):
        clip_p = FIXTURES_DIR / f"{lang}_clip.wav"
        try:
            # SAPI locally usually lacks hi-IN / ta-IN -> explicitly test edge_tts when online
            eng_used = _synthesize_text_to_wav(sample_txt, clip_p, voice_hint=lang, tts_info={"engine": "edge_tts"})
            multilingual[lang] = {
                "status": "OK",
                "file": clip_p.name,
                "engine": eng_used,
                "duration_s": round(_wav_duration_s(clip_p), 2),
                "text": sample_txt,
            }
        except Exception as exc:  # noqa: BLE001
            multilingual[lang] = {
                "status": "SKIP",
                "file": None,
                "reason": f"No local {lang} TTS voice installed and edge-tts failed ({type(exc).__name__}: {exc})",
            }

    # 6. Edge-case fixtures
    silence_wav = FIXTURES_DIR / "silence_5s.wav"
    _make_silence_wav(silence_wav, 5.0)

    noise_wav = FIXTURES_DIR / "noise_30s.wav"
    subprocess.run(
        [
            "ffmpeg", "-y", "-f", "lavfi", "-i", "anoisesrc=r=16000:c=white:a=0.05",
            "-t", "30", "-c:a", "pcm_s16le", str(noise_wav),
        ],
        capture_output=True, text=True, check=True,
    )

    fake_mp3 = FIXTURES_DIR / "fake_text.mp3"
    fake_mp3.write_text("This is plain ASCII text disguised with a .mp3 extension.\n", encoding="utf-8")

    # Corrupted MP3 (encode short snippet to MP3 then truncate to 600 bytes)
    valid_mp3_tmp = FIXTURES_DIR / "_valid_tmp.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(silence_wav), "-b:a", "64k", str(valid_mp3_tmp)],
        capture_output=True, text=True, check=True,
    )
    raw_mp3_bytes = valid_mp3_tmp.read_bytes()
    corrupt_mp3 = FIXTURES_DIR / "corrupt_truncated.mp3"
    corrupt_mp3.write_bytes(raw_mp3_bytes[:600])
    valid_mp3_tmp.unlink(missing_ok=True)

    # Valid tiny MP3 for strange filename upload checks
    special_mp3 = FIXTURES_DIR / "valid_tiny.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(silence_wav), "-t", "2", "-b:a", "32k", str(special_mp3)],
        capture_output=True, text=True, check=True,
    )

    # Over-limit WAV (> 20MB limit in .env.verify) using valid WAV header + 21MB zero PCM
    over_limit_wav = FIXTURES_DIR / "over_limit_21mb.wav"
    target_pcm_bytes = 21 * 1024 * 1024
    # Write standard 44-byte RIFF header + large zeroed PCM buffer cleanly
    with over_limit_wav.open("wb") as f:
        sr = 16000
        byte_rate = sr * 2
        f.write(b"RIFF")
        f.write(struct.pack("<I", 36 + target_pcm_bytes))
        f.write(b"WAVEfmt ")
        f.write(struct.pack("<IHHIIHH", 16, 1, 1, sr, byte_rate, 2, 16))
        f.write(b"data")
        f.write(struct.pack("<I", target_pcm_bytes))
        chunk = b"\x00" * (1024 * 1024)
        for _ in range(21):
            f.write(chunk)

    # Low-bitrate > 2 hour silent MP3 (7300 seconds ~ 7.3 MB < 20MB upload cap, > 7200s duration cap)
    too_long_mp3 = FIXTURES_DIR / "too_long_7300s.mp3"
    subprocess.run(
        [
            "ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono",
            "-t", "7300", "-c:a", "libmp3lame", "-b:a", "8k", str(too_long_mp3),
        ],
        capture_output=True, text=True, check=True,
    )

    dup_wav = FIXTURES_DIR / "duplicate_podcast.wav"
    shutil.copy2(podcast_wav, dup_wav)

    manifest = {
        "complete": True,
        "tts_engine": tts_info["engine"],
        "english_4topics": {
            "audio": eng_wav.name,
            "video": eng_mp4.name,
            "duration_s": round(_wav_duration_s(eng_wav), 3),
            "topics": [
                {
                    "id": t["id"],
                    "title": t["title"],
                    "start": eng_spans[i][0],
                    "end": eng_spans[i][1],
                    "text": t["text"],
                }
                for i, t in enumerate(TOPIC_SEGMENTS)
            ],
            "ground_truth_boundaries_s": [eng_spans[i][1] for i in range(len(TOPIC_SEGMENTS) - 1)],
            "reference_text": " ".join(t["text"] for t in TOPIC_SEGMENTS),
        },
        "meeting_2voices": {
            "audio": meeting_wav.name,
            "duration_s": round(_wav_duration_s(meeting_wav), 3),
            "turns": [
                {
                    "speaker_idx": 0 if vhint == "female" else 1,
                    "speaker_hint": vhint,
                    "start": meeting_spans[i][0],
                    "end": meeting_spans[i][1],
                    "text": txt,
                }
                for i, (vhint, txt) in enumerate(MEETING_TURNS)
            ],
            "reference_text": " ".join(txt for _v, txt in MEETING_TURNS),
            "planted_action_phrases": ["compliance report by Friday", "Redis Sentinel", "benchmark the read replica latency"],
            "planted_pii": {
                "emails": ["priya.sharma@example.org"],
                "phones": ["415-555-0192"],
                "persons": ["Vikram Mehta", "Priya", "Jordan"],
            },
        },
        "podcast_quotes": {
            "audio": podcast_wav.name,
            "duplicate_audio": dup_wav.name,
            "duration_s": round(_wav_duration_s(podcast_wav), 3),
            "quotes": PODCAST_QUOTES,
            "custom_vocab": ["ChromatinX", "QuorumMesh", "AcousticPulse"],
            "reference_text": PODCAST_SCRIPT,
        },
        "multilingual": multilingual,
        "edge_cases": {
            "silence_5s": silence_wav.name,
            "noise_30s": noise_wav.name,
            "fake_text": fake_mp3.name,
            "corrupt_truncated": corrupt_mp3.name,
            "valid_tiny_mp3": special_mp3.name,
            "over_limit_21mb": over_limit_wav.name,
            "too_long_7300s": too_long_mp3.name,
            "too_long_size_mb": round(too_long_mp3.stat().st_size / (1024 * 1024), 2),
        },
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    m = generate_all_fixtures(force=True)
    print(f"[fixtures] Generated fixtures cleanly. English duration={m['english_4topics']['duration_s']}s")
