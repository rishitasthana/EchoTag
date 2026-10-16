# EchoTag Pipeline Architecture

```
Uploaded Audio (MP3/WAV/M4A/FLAC/OGG)
           │
           ▼
[Stage 0.5: Audio Normalization] ──> 16 kHz Mono WAV
           │
           ▼
[Stage 1: Faster-Whisper ASR] ──> Word Tokens & Segments
           │
           ▼
[Stage 1b: Speaker Turns Tagging] ──> Pause Clustering Turns
           │
           ▼
[Stage 2: TextTiling Chaptering] ──> Semantic Depth Boundaries
           │
           ▼
[Stage 3: DistilBART Synthesis] ──> Summaries & AI Smart Tags
           │
           ▼
[Stage 4: Audio Analytics] ──> Fillers (ums, uhs) & Dead Air
```
