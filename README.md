<p align="center">
  <img src="frontend/public/logo-banner.png" alt="EchoTag — Audio and Video Intelligence Platform" width="600" style="border-radius: 12px;" />
</p>

# EchoTag — Audio & Video Intelligence Platform

[![Python](https://img.shields.io/badge/python-3.11%20%7C%203.12-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.111+-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19.2-61DAFB.svg)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/TailwindCSS-v4-38B2AC.svg)](https://tailwindcss.com/)
[![Whisper](https://img.shields.io/badge/ASR-faster--whisper-orange.svg)](https://github.com/SYSTRAN/faster-whisper)
[![PWA](https://img.shields.io/badge/PWA-Offline%20Read--Only-7c3aed.svg)](frontend/vite.config.js)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**EchoTag** is a local-first **audio and video intelligence platform** built around accurate speech transcription, adaptive semantic chaptering, cross-recording search, and timestamp-grounded Q&A. Every processed recording can be viewed through four modular lenses on top of its chapters: **Overview**, **Study**, **Meeting**, and **Podcast**.

Everything works **100% offline out of the box** using built-in local models (`faster-whisper`, `all-MiniLM-L6-v2`, `sshleifer/distilbart-cnn-12-6`, local lexicon/regex NLP), with optional upgrades for cloud LLMs (**Gemini** / **OpenAI**), neural diarization (`pyannote.audio`), spaCy NER, and VADER sentiment.

---

## Core Capabilities

- **Transcription & Custom Vocabulary**: CTranslate2 `faster-whisper` ASR (`tiny`–`large-v3`), optional direct-to-English translation (`task="translate"`), per-user and per-upload vocabulary hotwords (`initial_prompt` / `hotwords`), and HTTP Range (`206`) media streaming under `/api/v1/media/{job_id}`.
- **Semantic Chaptering & Chapter Editor**: TextTiling depth-score segmentation over sliding MiniLM sentence windows, interactive chapter rename/split/merge with selective summary recomputation, scene-detected video keyframes / audio waveform thumbnails, and cross-recording **Related Chapters** discovery.
- **Four Modular Lenses**:
  - **Overview**: Variable-length summary (`tldr`, `bullets`, `detailed` with optional translation), action items, chapters, and density heatmap scrubber.
  - **Study**: Plain-English explanations, structured notes & glossary, cue cards, interactive 4-option MCQs, and Q&A bank generated per chapter with Pydantic validation.
  - **Meeting**: Decisions, action items with owners & due dates, follow-ups, and structured minutes.
  - **Podcast**: Episode show notes, YouTube-formatted `"00:00 Title"` chapter lists, and substring-verified verbatim quotable moments.
- **Knowledge, Navigation & Analytics**:
  - Entity index (`/entities`) across recordings (people, orgs, places, dates, numbers).
  - Semantic topic playlists (`/playlists`) with sequential queue playback, two-recording comparison (`/compare`), and FFmpeg custom clip export (`/clips`, capped at 10 minutes).
  - Speaker-filtered grounded Q&A (`"what did <speaker> say about ..."`), fluent telemetry (fillers, dead air, talk-time), and 60s sentiment timeline charts.
- **Ask Your Library (RAG)**: One question across every recording (`POST /api/v1/ask`). Transcripts are split into overlapping passages, ranked with MiniLM embeddings and BM25 merged by reciprocal rank fusion, and each answer cites the exact sentence and second it comes from. Gemini or OpenAI writes the answer when a key is set; without one the best quotes are returned.
- **Team Workspaces**: Shared recordings with owner, editor and viewer roles checked on the server for every request, and one-time invite links that are stored only as hashes.
- **Monitoring Dashboard**: Processing time per pipeline stage, success rate, failures and speed, plus server health for administrators (`python -m scripts.set_admin <email>`).
- **Speakers by Voice**: A small ONNX voiceprint model and hierarchical clustering tell speakers apart on the CPU, without a Hugging Face account (`python -m scripts.download_speaker_model`).
- **Live Capture & Offline PWA**:
  - Browser `AudioWorklet` 16kHz PCM streaming over `/ws/live` with energy VAD, `tiny`/`base` Whisper live captions, concurrency/duration caps, and automatic pipeline queuing on stop.
  - Installable PWA shell (`vite-plugin-pwa`) caching UI assets + opened transcripts/chapters/notes for read-only offline reading without ever caching media files, tokens, or API keys.
- **Automation, Privacy & Integrations (`Settings > API`)**:
  - Scoped SHA-256 hashed API keys (`X-API-Key` with `read`/`write` scopes & per-key rate limits).
  - HMAC-SHA256 signed webhooks (`job.completed`, `job.failed`) with SSRF validation, delivery logs, and Celery backoff retries.
  - Podcast RSS feed subscriptions (`feedparser`, `guid + SHA-256` deduplication) and optional `WATCH_DIR` folder ingestion.
  - Non-destructive PII redaction (`?redact=true`) for transcript views, shared links, and exports.
  - Optional SMTP email digests, Slack incoming webhooks, and Notion Markdown-to-blocks export.

---

## System Architecture

```mermaid
flowchart TD
    subgraph Client ["Frontend PWA (React 19 + Vite 8 + Tailwind CSS v4)"]
        Home["Home / Explore / Entities / Playlists / Compare"]
        Upload["Upload / URL / Mic / Live AudioWorklet (/ws/live)"]
        Studio["Player Studio (Overview, Study, Meeting, Podcast Lenses)"]
        Settings["Settings UI (API Keys, Webhooks, RSS, Integrations)"]
        SW["Workbox SW + Read-Only Offline Cache"]
    end

    subgraph Mobile ["Mobile App (Expo + React Native)"]
        MobileApp["Library / Record / Upload / Player"]
    end

    subgraph API ["FastAPI Backend (/api/v1 & /ws/live)"]
        Auth["auth.py (JWT + Scoped X-API-Key + Rate Limits)"]
        Routes["routes.py (Media 206, Lenses, Search, Clips, Automation, WS)"]
        Exports["exports.py (Per-Lens PPTX, DOCX, Cue Cards, HTML, MD, SRT, VTT, Redaction)"]
    end

    subgraph QueueAndStorage ["Storage & Async Workers"]
        Mongo[(MongoDB: jobs, users, api_keys, webhooks, subscriptions)]
        Redis[(Redis Broker + Beat Scheduler)]
        Disk[(UPLOAD_DIR: media, thumbnails, normalized WAVs)]
    end

    subgraph Pipeline ["Audio/NLP Processing Pipeline"]
        ASR["ffmpeg + faster-whisper (Vocab Prompting + Live VAD)"]
        NLP["MiniLM TextTiling + DistilBART + Entities + Density + Sentiment"]
        Lenses["Map-Reduce Lens Generators (Local / Gemini / OpenAI)"]
        Hooks["Webhooks + RSS Poller + Email / Slack / Notion"]
    end

    Client --> API
    Mobile -- "X-API-Key" --> API
    Client --> SW
    API --> Mongo
    API --> Redis
    API --> Disk
    Redis --> Pipeline
    Pipeline --> Mongo
    Pipeline --> Disk
    Pipeline --> Hooks
```

---

## Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` before running locally or via Docker Compose. Secrets stay strictly server-side and are never returned to the frontend.

| Variable | Default | Description |
|---|---|---|
| `MONGO_URI` | `mongodb://localhost:27017` | MongoDB connection string |
| `MONGO_DB_NAME` | `echotag` | MongoDB database name |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis URL for Celery broker & beat scheduler |
| `UPLOAD_DIR` | `./uploads` | Local storage root for media, WAVs, and chapter thumbnails |
| `BENCHMARK_RESULTS_PATH` | `./benchmark_results.json` | JSON report path read by `/api/v1/evaluation` |
| `WHISPER_MODEL_SIZE` | `small` | Default batch ASR model (`tiny`, `base`, `small`, `medium`, `large-v2`, `large-v3`) |
| `WHISPER_DEVICE` | `cpu` | Inference device (`cpu` or `cuda`) |
| `WHISPER_COMPUTE_TYPE` | `int8` | CTranslate2 quantization type |
| `SIMILARITY_PERCENTILE` | `25` | Adaptive TextTiling depth percentile for chapter boundaries |
| `SENTENCE_WINDOW` | `3` | Sliding sentence window half-width for embeddings |
| `MIN_CHAPTER_DURATION` | `30` | Minimum chapter length in seconds before merging |
| `SILENCE_THRESHOLD_DB` | `40` | Librosa silence threshold for dead-air detection |
| `MIN_SILENCE_DURATION_S` | `2.0` | Minimum dead-air stretch in seconds |
| `MAX_UPLOAD_SIZE_MB` | `500` | Maximum uploaded file size (MB) |
| `MAX_DURATION_S` | `14400` | Maximum media duration in seconds (4 hours) |
| `MAX_CLIP_DURATION_S` | `600` | Maximum on-demand FFmpeg clip export length (10 minutes) |
| `DENSITY_WINDOW_S` | `30` | Window size in seconds for scrubber density heatmap |
| `WHISPER_PROMPT_MAX_CHARS` | `600` | Character limit for custom vocabulary `initial_prompt` / hotwords |
| `RELATED_CHAPTERS_MIN_SCORE` | `0.30` | Minimum cosine similarity for cross-recording chapter links |
| `RELATED_CHAPTERS_TOP_N` | `5` | Maximum related chapters returned per chapter |
| `AUTH_RATE_LIMIT_PER_MIN` | `20` | Per-IP rate limit on `/auth/login` and `/auth/demo` |
| `ASK_RATE_LIMIT_PER_MIN` | `30` | Per-user rate limit on `/jobs/{id}/ask` |
| `LENS_RATE_LIMIT_PER_MIN` | `15` | Per-user rate limit on lens generation, webhook/RSS checks & integration actions |
| `API_KEY_RATE_LIMIT_PER_MIN` | `60` | Default per-key rate limit for `X-API-Key` requests |
| `RSS_MAX_FEEDS_PER_USER` | `10` | Maximum RSS subscriptions allowed per user |
| `RSS_MAX_EPISODES_PER_POLL` | `3` | Maximum new episodes ingested per subscription poll |
| `RSS_POLL_INTERVAL_MINUTES` | `15` | Celery Beat polling cadence for RSS feeds |
| `WATCH_DIR` | `""` | Optional local/mounted directory for automatic ingestion (off when blank) |
| `LIVE_WHISPER_MODEL_SIZE` | `tiny` | Whisper model used by `/ws/live` (`tiny` or `base`) |
| `LIVE_MAX_CONCURRENT_SESSIONS` | `2` | Maximum simultaneous `/ws/live` streams per user |
| `LIVE_MAX_DURATION_S` | `1800` | Hard capture duration cap per live stream (seconds) |
| `LIVE_SAMPLE_RATE` | `16000` | PCM sample rate expected by `/ws/live` (Hz) |
| `LIVE_CHUNK_STEP_S` | `2.0` | Seconds of audio between live partial transcription updates |
| `CORS_ORIGINS` | `["http://localhost:5173"]` | Allowed frontend origins |

---

## Optional Features & Feature Flags

EchoTag runs offline cleanly using only `backend/requirements.txt`. Enable optional capabilities by installing extras and setting their flags in `backend/.env`:

| Feature | Flags / Env Vars | Behavior When Disabled or Missing |
|---|---|---|
| **Cloud LLM Upgrades** | `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | Falls back to deterministic offline local NLP generators |
| **spaCy Entity NER & PII** | `ENABLE_SPACY_NER=true`, `SPACY_MODEL=en_core_web_sm` | Falls back to regex/heuristic extraction & redaction |
| **Pyannote Neural Diarization** | `ENABLE_PYANNOTE=true`, `HF_TOKEN=...` | Falls back to `"Speaker turns"` pause-based diarization with UI notice |
| **VADER / Transformer Sentiment** | `ENABLE_SENTIMENT_MODEL=true` | Uses offline deterministic lexicon sentiment scoring |
| **SMTP Email Digests** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_USE_TLS` | Email digest sends return a clear setup error until configured |
| **Slack / Notion / Signing** | `SLACK_DEFAULT_WEBHOOK_URL`, `NOTION_API_KEY`, `NOTION_DEFAULT_PARENT_PAGE_ID`, `INTEGRATIONS_SECRET` | Users can configure per-account encrypted overrides in `Settings > Integrations` |

---

## Running with Docker Compose

Run MongoDB, Redis, FastAPI backend, Celery worker, and React production build with one command:

```bash
# Optional: create backend/.env from backend/.env.example first
docker compose up --build -d
```

- **Web App (Nginx)**: `http://localhost:3000`
- **Backend API & OpenAPI Docs**: `http://localhost:8000/docs`
- To also run Celery Beat for scheduled cleanup and Podcast RSS polling:
  ```bash
  docker compose run -d --no-deps backend celery -A app.worker.celery_app beat --loglevel=info
  ```

---

## Running Locally (Development)

```bash
# 1. Backend API (port 8000)
cd backend
.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Celery Worker (optional — FastAPI falls back to background threads)
cd backend
.venv\Scripts\celery -A app.worker.celery_app worker --pool=solo --loglevel=info

# 3. Frontend Vite Dev Server (port 5173)
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173`, click **Try Demo Account** in the header (seeds a real completed recording automatically), or sign up and upload media.

---

## Mobile App (iPhone & Android)

The Expo app in [`mobile/`](mobile/README.md) records or uploads audio, follows processing, and plays recordings with a synced transcript and chapters. To try it on a phone, start the backend so other devices on your network can reach it:

```bash
cd backend
.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Then follow [mobile/README.md](mobile/README.md) for phone setup, finding your computer's LAN address, the hotspot alternative, and building an Android APK.

---

## Running Tests & Benchmarks

### Test Suites & Linting

```bash
# Backend pytest suite (requires MongoDB running locally)
cd backend
.\.venv\Scripts\pytest tests/ -v

# Backend linter
ruff check backend/

# Frontend linter & PWA production build
cd frontend
npm run lint
npm run build
```

### ASR & Chapter Segmentation Benchmark

Run the scientific benchmark (`WER`, `Pk`, `WindowDiff`) to generate `./benchmark_results.json` read by `/about/evaluation`:

```bash
cd backend
.\.venv\Scripts\python -m pipeline.evaluation
```

Then visit `http://127.0.0.1:5173/about/evaluation` (or `GET /api/v1/evaluation`).

---

## Known Limitations

- **CPU ASR & Summarization Throughput**: Running `faster-whisper small` + `distilbart-cnn-12-6` on CPU (`int8`) is well suited for development and single-node use; long 1–2 hour recordings take several minutes unless GPU (`WHISPER_DEVICE=cuda`) or a cloud LLM (`GEMINI_API_KEY` / `OPENAI_API_KEY`) is enabled.
- **Speaker Attribution**: Voices are compared per transcript sentence, so a sentence in which two people speak gets one label, and similar voices can be merged. Without the voice model (and without `ENABLE_PYANNOTE=true`), speakers change at long pauses (**Speaker turns**).
- **In-Process Sliding-Window Rate Limiting**: Built-in rate limiting in `app/core/rate_limit.py` uses in-memory per-process buckets; horizontally scaled multi-worker API deployments should place Redis or an API gateway in front.
- **Local Filesystem Media Storage**: Uploaded media, WAVs, and thumbnails live under `UPLOAD_DIR` rather than an object store (S3/GCS), with daily retention cleanup handled by Celery Beat (`JOB_TTL_DAYS`).
- **Offline PWA Scope**: For privacy and storage bounds, the PWA caches only the UI shell and the most recent 10 opened recordings' transcripts/chapters/notes in read-only mode — binary audio/video files, tokens, API keys, and webhook/integration secrets are never cached offline.

---

## License

Licensed under the MIT License. See [LICENSE](LICENSE) for details.
