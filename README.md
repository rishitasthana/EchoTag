<p align="center">
  <img src="frontend/public/logo-banner.png" alt="EchoTag — Audio Intelligence Platform" width="600" style="border-radius: 12px;" />
</p>

# EchoTag — Audio Intelligence Platform

**Executive audio intelligence & chapter navigator.** Upload a podcast, lecture, or meeting recording and get:

-  Word/sentence-level timestamped transcript
-  Semantically coherent auto-chapters (topic-shift detection via sentence embeddings)
-  AI-generated title and summary per chapter  
- Filler word markers (um, uh, like, you know…)
- Dead air detection
- Interactive player with karaoke-style transcript sync and clickable chapter sidebar

---

## Tech Stack

| Layer | Tech |
|---|---|
| API | FastAPI + Python 3.11 |
| Queue | Celery + Redis |
| Database | MongoDB (motor async driver) |
| ASR | `faster-whisper` (CTranslate2 CPU-optimised) |
| Embeddings | `all-MiniLM-L6-v2` (sentence-transformers) |
| Summarisation | `sshleifer/distilbart-cnn-12-6` |
| Silence detection | `librosa` |
| Audio normalisation | `ffmpeg` |
| Frontend | React + Vite |

---

## Prerequisites

Install these before running:

- **Python 3.11** — [python.org](https://www.python.org/downloads/)
- **Node.js 18+** — [nodejs.org](https://nodejs.org/)
- **Redis** — [redis.io/docs/getting-started](https://redis.io/docs/getting-started/) or via Docker
- **MongoDB** — [mongodb.com/try/download](https://www.mongodb.com/try/download/community) or via Docker
- **FFmpeg** — on PATH ([ffmpeg.org](https://ffmpeg.org/download.html))

### Quickest way to get Redis + MongoDB (Docker)
```bash
docker-compose up -d
```

---

## Setup

### Backend

```bash
cd backend

# Create virtual environment
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # Linux/Mac

# Install CPU-only torch FIRST (avoids downloading 2.5 GB CUDA build)
pip install torch --index-url https://download.pytorch.org/whl/cpu

# Install remaining dependencies
pip install -r requirements.txt

# Download NLTK punkt tokenizer (one-time)
python -c "import nltk; nltk.download('punkt_tab')"

# Copy environment config
copy .env.example .env          # Windows
# cp .env.example .env          # Linux/Mac
```

### Frontend

```bash
cd frontend
npm install
```

---

## Running

Open **three separate terminals**:

**Terminal 1 — FastAPI server:**
```bash
cd backend
.venv\Scripts\activate
uvicorn app.main:app --reload --port 8000
```

**Terminal 2 — Celery worker (Windows):**
```bash
cd backend
.venv\Scripts\activate
celery -A app.worker.celery_app worker --pool=solo --loglevel=info
```
> `--pool=solo` is required on Windows (no `fork()`). On Linux/Mac, omit it.

**Terminal 3 — Frontend dev server:**
```bash
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Configuration

All tunable constants live in `backend/.env`. Key settings:

| Variable | Default | Notes |
|---|---|---|
| `WHISPER_MODEL_SIZE` | `small` | `tiny/base/small/medium/large-v2`. Larger = better quality, slower. |
| `SIMILARITY_PERCENTILE` | `25` | Controls chapter density. Lower = more chapters. |
| `SENTENCE_WINDOW` | `3` | Embedding sliding window half-width. |
| `MIN_CHAPTER_DURATION` | `30` | Minimum chapter length in seconds. |
| `MIN_SILENCE_DURATION_S` | `2.0` | Minimum silence to flag as dead air. |
| `MAX_UPLOAD_SIZE_MB` | `500` | Hard upload size cap. |
| `MAX_DURATION_S` | `7200` | Hard audio duration cap (2 hours). |

---

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/upload` | Upload audio file → returns `job_id` |
| `GET` | `/api/v1/status/{job_id}` | Poll processing status |
| `GET` | `/api/v1/results/{job_id}` | Fetch full results |
| `GET` | `/api/v1/audio/{job_id}` | Stream audio file |
| `GET` | `/health` | Health check |

---

## Pipeline Stages

```
upload → normalise (ffmpeg 16kHz mono WAV)
       → transcribe (faster-whisper small)
       → split sentences (nltk.sent_tokenize + timestamp interpolation)
       → segment chapters (all-MiniLM-L6-v2 + adaptive percentile threshold)
       → summarise chapters (distilbart-cnn-12-6)
       → detect fillers (regex on word timestamps)
       → detect dead air (librosa)
       → persist to MongoDB
       → status = "done"
```

---

## Project Structure

```
EchoTag/
├── backend/
│   ├── app/
│   │   ├── core/          # config, database, storage
│   │   ├── api/v1/        # routes, schemas
│   │   ├── models/        # job CRUD
│   │   └── worker/        # Celery app + tasks
│   ├── pipeline/          # ML stages (each independently testable)
│   │   ├── audio_normalizer.py
│   │   ├── transcription.py
│   │   ├── sentence_splitter.py
│   │   ├── segmentation.py
│   │   ├── summarization.py
│   │   ├── filler_detection.py
│   │   └── dead_air.py
│   └── scripts/
│       └── test_segmentation.py   # standalone chapter detection tester
├── frontend/
│   └── src/
│       ├── pages/          # UploadPage, PlayerPage
│       ├── components/     # AudioPlayer, ChapterSidebar, TranscriptPanel, StatusPoller
│       ├── hooks/          # useJobStatus (polling)
│       ├── api/            # client.js (axios)
│       └── styles/         # index.css (full design system)
└── docker-compose.yml      # Redis + MongoDB
```

---

## Known Limitations (MVP)

- **Title generation** uses extractive truncation of the summary (first ~8 words). This can produce awkward mid-thought titles. The `_generate_title()` function in `summarization.py` is a clean swap point — replace it with a headline model or LLM call without touching any other code.
- **`uploads/` directory grows unbounded.** Files are never cleaned up in the MVP. Add a TTL cleanup job (e.g., delete job dirs older than 7 days) when needed. The `delete_audio(job_id)` stub in `storage.py` is the right place to call.
- **Celery `--pool=solo`** on Windows runs one task at a time. Use `gevent` or `eventlet` for Windows production concurrency, or deploy on Linux with the default `prefork` pool.
- **CPU-only inference.** `faster-whisper` and sentence-transformers will use GPU automatically if available — change `WHISPER_DEVICE=cuda` in `.env`.

---

## Testing Segmentation

To tune chapter detection parameters without running the full pipeline:

```bash
cd backend
.venv\Scripts\activate
python scripts/test_segmentation.py --transcript path/to/transcript.json
```

The script loads any `[{start, end, text}]` JSON file (e.g. from `/api/v1/results/{job_id}` → `.transcript`), runs segmentation with your current `.env` settings, and prints detected chapters with timing and similarity curve stats.
