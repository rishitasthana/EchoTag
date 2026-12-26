<p align="center">
  <img src="frontend/public/logo-banner.png" alt="EchoTag" width="600" />
</p>

# EchoTag

[![CI](https://github.com/rishitasthana/EchoTag/actions/workflows/ci.yml/badge.svg)](https://github.com/rishitasthana/EchoTag/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.11%20%7C%203.12-3776AB.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![Expo](https://img.shields.io/badge/Expo-58-000020.svg)](https://expo.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248.svg)](https://www.mongodb.com/)

**EchoTag turns long recordings into something you can read, search and question.** Give it a lecture, meeting, podcast or video. It writes a transcript with timestamps, works out who is speaking, splits the recording into chapters by topic and summarises each one. You can then ask a question across everything you have recorded, and jump to the second where the answer was said.

It has a website, an app for iPhone and Android, and an API. The speech recognition, search and summaries run on your own computer, on an ordinary processor, without a paid service.

**Contents:** [Why](#why-echotag) · [Screenshots](#screenshots) · [Features](#features) · [Architecture](#architecture) · [What happens to a recording](#what-happens-to-a-recording) · [How the key parts work](#how-the-key-parts-work) · [Results](#measured-results) · [Testing](#testing-and-ci) · [Setup](#getting-started) · [Limitations](#known-limitations)

---

## Why EchoTag

A two-hour recording is hard to use. You can't skim it, you can't search it, and finding one sentence means dragging a slider back and forth. A plain transcript helps only a little, because it is a wall of text with no structure.

EchoTag is built around three ideas:

1. **Structure comes from the content.** Chapters start where the topic changes, not every ten minutes.
2. **Every answer can be checked.** Chapters, notes, quotes and answers all lead back to a moment you can play.
3. **It works without the cloud.** After the models are downloaded, recordings are processed on your own machine. A Gemini or OpenAI key is an optional upgrade for the written parts. With a key set, transcript text is sent to that provider.

---

## Screenshots

<!-- TO ADD: save images in docs/screenshots/ and replace each cell with, for example:
     <img src="docs/screenshots/player.png" width="400" alt="Player with chapters" />
     For the demo video, drag an .mp4 into the README editor on GitHub and paste the link it gives you. -->

**Demo video:** _to add_

| Player and chapters | Ask your library | Monitoring | Mobile app |
|---|---|---|---|
| _Screenshot to add_ | _Screenshot to add_ | _Screenshot to add_ | _Screenshot to add_ |

---

## Features

### Turn a recording into text

- **Many ways in:** upload one or several audio or video files, record with the microphone, paste a link (including YouTube), subscribe to a podcast feed or watch a folder.
- **Transcription** with Whisper, in the language it detects or translated to English. You can add names and technical terms so that they are spelled correctly.
- **Live captions** while you speak. Stopping sends the recording through the full process.
- **Speakers told apart by voice**, for new recordings and existing ones. Speakers can be renamed.

### Understand it

- **Chapters by topic**, each with a title, summary and thumbnail. They can be renamed, split and merged.
- **Four views of the same recording:**

  | View | What it gives you |
  |---|---|
  | Overview | Summary in three lengths, chapters and a heatmap of the densest parts |
  | Study | Notes, glossary, cue cards, multiple-choice questions and Q&A |
  | Meeting | Decisions, action items with owners and due dates, follow-ups and minutes |
  | Podcast | Show notes, a chapter list ready for YouTube and word-for-word quotes |

- **Analytics:** talk time per speaker, filler words, long silences and mood over time.

### Find things again

- **Ask your library:** one question across all recordings, answered with links to the exact moments.
- **Ask one recording,** including questions such as "what did Priya say about the budget?"
- **Search by meaning,** an index of people, places, organisations and dates, related chapters in other recordings, topic playlists and a comparison of two recordings.

### Share and connect

- **Team workspaces** with owner, editor and viewer roles and one-time invite links.
- **Public links** that can be withdrawn, clips of up to 10 minutes, and an option to hide names, emails and phone numbers.
- **Exports:** PowerPoint, Word, HTML, Markdown, plain text, SRT and VTT subtitles, JSON and cue cards for Anki or Quizlet.
- **Integrations:** API keys with read or write access, signed webhooks, email, Slack and Notion.

### Run it

- **Monitoring dashboard:** success rate, processing speed, the time each step takes and recent failures. Administrators also see server health.

### Website and mobile app

Both use the same API and the same account.

| | Website | Mobile app |
|---|---|---|
| Upload, record, paste a link, live captions | Yes | Yes |
| Transcript, chapters, the four views, editing | Yes | Yes |
| Library questions, workspaces, monitoring | Yes | Yes, but workspace roles are changed on the website |
| Playlists, compare, people and places, API keys, webhooks | Yes | Yes |
| Reading without a connection | The last 10 recordings opened, as text | No |

The website can be installed like an app. Setup for a phone is in [mobile/README.md](mobile/README.md).

---

## Architecture

```mermaid
flowchart TD
    Web["Website<br/>React 19, Vite"]
    Phone["Mobile app<br/>Expo, React Native"]

    subgraph Server ["Server"]
        API["API<br/>FastAPI"]
        Worker["Worker<br/>Celery, or a background thread"]
    end

    subgraph Data ["Data"]
        Mongo[("MongoDB<br/>users, transcripts, passages")]
        Redis[("Redis<br/>job queue")]
        Disk[("Disk<br/>audio, video, thumbnails")]
    end

    Models["Local models<br/>Whisper, MiniLM, DistilBART, CAM++"]
    LLM["Gemini or OpenAI<br/>(optional)"]

    Web -- "JWT" --> API
    Phone -- "API key" --> API
    API --> Mongo
    API --> Disk
    API -- "new recording" --> Redis --> Worker
    Worker --> Models
    Worker --> Mongo
    Worker --> Disk
    Worker -.-> LLM
    API -.-> LLM
```

The API never transcribes inside a request. It saves the file, queues the work and answers straight away, and the clients follow the progress. If Redis isn't running, the work happens in a background thread of the API instead, so a single computer needs only MongoDB and FFmpeg.

### Tech stack

| Part | Technology | Why |
|---|---|---|
| API | FastAPI, Pydantic v2, Motor | Async requests, and every input and answer is checked against a schema |
| Background work | Celery, Redis | Processing takes minutes, so it runs in its own process and never blocks the API |
| Database | MongoDB | A recording is one document with nested chapters, transcript and notes |
| Speech to text | faster-whisper (`small`, int8) | Whisper accuracy at a speed that is usable without a graphics card |
| Meaning | all-MiniLM-L6-v2 | Small and quick, 384 numbers per text. One model serves chapters, search and questions |
| Summaries | DistilBART CNN 12-6 | Writes summaries locally. It has half the decoder layers of the full BART model, so it is faster |
| Voices | WeSpeaker CAM++ on ONNX Runtime | 29 MB, runs on the processor and needs no account |
| Website | React 19, Vite 8, Tailwind CSS 3, PWA | |
| Mobile | Expo 58, React Native 0.88, TypeScript | One codebase for iPhone and Android |
| Delivery | Docker Compose, Nginx, GitHub Actions | |

### Code map

```text
backend/app/         API routes, sign-in, database models, background tasks
backend/pipeline/    Audio and language processing, mostly without database access
backend/tests/       Backend tests
frontend/            Website
mobile/              iPhone and Android app
verification/        End-to-end checks against a running Docker stack
docs/                Notes on architecture, API and security
```

---

## What happens to a recording

1. **Check and store.** The real file type is read from its contents, not its name. A file you already uploaded returns the existing recording.
2. **Convert.** FFmpeg produces a 16 kHz mono WAV and refuses anything over 4 hours.
3. **Transcribe.** Whisper returns text with a time for every word. Recordings over 20 minutes are handled in parts, so memory use doesn't grow with length. Each part ends at the quietest moment of its last 30 seconds, so no word is cut in half.
4. **Label speakers.** The text is split into sentences, and each sentence gets a speaker.
5. **Find chapters** where the topic changes.
6. **Summarise** each chapter and give it a title.
7. **Analyse the audio** for filler words and long silences.
8. **Highlights and notes.** A highlight clip, thumbnails, names and places, mood, the heatmap and the chosen view.
9. **Index** the transcript for library questions.

Each step is timed for the monitoring dashboard. When one fails, the recording shows which step it was and can be tried again. Work interrupted by a restart is marked as failed instead of appearing to run forever.

---

## How the key parts work

### Chapters that follow the topic

Code: [`segmentation.py`](backend/pipeline/segmentation.py)

1. MiniLM turns every sentence into a vector, so sentences about the same thing are close together.
2. At every gap between two sentences, the average of the three sentences before is compared with the three after. This gives a curve that dips where the topic changes.
3. The curve is smoothed, and each dip is scored by how deep it is compared with the peaks on both sides. This is the idea behind the TextTiling algorithm.
4. The deep dips become chapter boundaries. Chapters under 30 seconds are merged with a neighbour.

**Why not a fixed limit?** A focused lecture is similar to itself all the way through, and a rambling conversation never is. One fixed number would cut the first too rarely and the second too often. EchoTag takes the limit from each recording's own curve.

### Questions across the library (RAG)

Code: [`library_rag.py`](backend/pipeline/library_rag.py), [`library_index.py`](backend/app/services/library_index.py)

```mermaid
flowchart LR
    Q["Question"] --> M["Search by meaning<br/>MiniLM vectors"]
    Q --> W["Search by words<br/>BM25"]
    M --> R["Merge rankings<br/>(reciprocal rank fusion)"]
    W --> R
    R --> S["Find the exact<br/>sentence"] --> L{"AI key set?"}
    L -- "yes" --> A["Written answer,<br/>sources checked"]
    L -- "no" --> B["Best quotes"]
```

1. Transcripts are split into passages of about 80 words that overlap by one sentence, so a thought on the border is complete in one of them.
2. Two searches run side by side. Vectors find passages that mean the same in other words. BM25 finds exact names and numbers, which vectors often miss.
3. Their scores can't be compared, so reciprocal rank fusion merges the two lists by position. One recording can supply at most four of the eight sources.
4. Within each passage, the sentence closest to the question becomes the moment you can play.
5. With a Gemini or OpenAI key, the model writes an answer from those passages only and must number its sources. Numbers that match no source are removed. An answer without any valid source is replaced by the quotes.

**Why no vector database?** Comparing vectors in memory is quick up to roughly 100,000 passages, an estimate that equals about 1,000 hours of speech. A separate database would add a service to run without a benefit at this size.

**When a transcript is edited,** its passages are rebuilt. The new set is stored in full before the switch, so a question asked meanwhile never sees half of it.

### Who said what

Code: [`voice_speakers.py`](backend/pipeline/voice_speakers.py)

1. The pauses inside a sentence are removed, and up to 5 seconds of its speech go to CAM++, a speaker recognition network. It returns a voiceprint: a vector that is similar for the same voice.
2. Hierarchical clustering groups the voiceprints, so the number of people doesn't have to be known.
3. Groups with under 3% of the speech are treated as noise. Every sentence then goes to the closest remaining voice.

**An edge case that mattered:** a microphone paused for ten seconds in the middle of a sentence was labelled as a second person. The code was comparing the silence. Removing pauses first fixed it, and a test now covers it.

### Workspaces and permissions

Code: [`workspaces.py`](backend/app/api/v1/workspaces.py), [`auth.py`](backend/app/api/v1/auth.py)

One function decides what a user may do with a recording, and the routes that read or change it call it. Someone who may not know about a recording gets "not found", so the answer doesn't reveal that it exists. Someone who may see it but not change it gets "forbidden". Hiding buttons in the website and the app is only for convenience. Invite links work once, and the database keeps only their hash.

### Security

- Access tokens last 15 minutes. Refresh tokens are replaced at every use, and using an old one ends the session.
- Passwords are stored with bcrypt. API keys and refresh tokens are stored only as SHA-256 hashes.
- Links you import are checked against private and local addresses, also after redirects, so the server can't be used to reach an internal network (SSRF).
- Transcripts are treated as untrusted text when they are sent to a language model, because a recording could contain spoken instructions.
- More in the [threat model](docs/security/THREAT_MODEL.md), the [security checklist](docs/security/CHECKLIST.md) and the [accepted risks](docs/security/ACCEPTED_RISKS.md).

---

## Measured results

Measured on a laptop with an AMD Ryzen 5 5600H (6 cores) and 16 GB of memory, without using a graphics card.

**A real recording:** a two-person podcast of 2 hours 22 minutes, in English, with Whisper `small`.

| What | Result |
|---|---|
| Complete processing | 48 minutes, about 3 times faster than real time |
| Transcript | 3,213 lines |
| Chapters | 52 |
| Speaker labels by voice, run separately | About 1 minute, two speakers found |

There is no hand-made transcript or speaker list for this podcast, so these figures show speed and scale, not accuracy.

**Accuracy on test recordings:** from the [verification report](verification/REPORT.md) of 21 December 2026, with the smaller Whisper `base`.

| What | Result | Meaning |
|---|---|---|
| Word error rate, one voice, 3 minutes | 7.3% | Lower is better |
| Word error rate, two-voice meeting | 10.6% | Lower is better |
| Chapter boundaries, Pk and WindowDiff | 0.14 each | 0 is perfect. It found 3 of 4 chapters |
| Questions about one recording | 10 of 10 pointed to a matching passage | Matched automatically by shared words |
| Questions without an answer in the recording | 3 of 3 refused | EchoTag said it found nothing |

These recordings use computer voices without background noise. Expect more mistakes with real microphones, accents and people talking over each other.

**Voices:** 24 sentences by three computer voices were all grouped correctly, and the result stayed the same over a wide range of settings. The setting was chosen with the help of these recordings, so this is a check and not an independent accuracy score.

---

## Testing and CI

| Suite | Tests | What it covers |
|---|---|---|
| Backend (`pytest`) | 205 | Pipeline steps, API routes, permissions between users, security and past bugs |
| Mobile (`jest`) | 128 | Library, upload, recording, playback, live captions, roles and answers from the server |
| Website (`node --test`) | 6 | Past bugs in the interface and media links |

Counted on 26 December 2026. On every push to `master` and every pull request, [GitHub Actions](.github/workflows/ci.yml) checks the backend and website code style, runs the backend tests with MongoDB and Redis, builds the website and the Docker image, and scans the code and dependencies for known security problems. The mobile and website tests are run by hand.

A separate end-to-end run starts the whole Docker stack and tests it from outside, including attempts to read another user's data. The run of 21 December passed 39 checks, failed none and skipped 3. It was made before library questions, workspaces, monitoring and voice labels were added.

```powershell
# Backend: needs MongoDB. The tests write to a database of their own
cd backend
$env:MONGO_DB_NAME = "echotag_test"
.venv\Scripts\pip install pytest pytest-asyncio
.venv\Scripts\python -m pytest

# Website
cd frontend
npm run lint
npm run typecheck
node --test

# Mobile
cd mobile
npm run lint
npm run typecheck
npm test
```

Run each block from the main folder. The backend style check is `ruff check backend/`, also from the main folder. `python -m pipeline.evaluation` in `backend` writes the accuracy report shown on the website under **/about/evaluation**.

---

## Getting started

### With Docker

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/). The first build downloads the models and takes a while.

```bash
docker compose up --build -d
```

Open the website at `http://localhost:3000`. The API documentation is at `http://localhost:8000/docs`.

Podcast feeds, the watched folder and the cleanup of old recordings also need the scheduler. The cleanup **deletes recordings older than 7 days** (`JOB_TTL_DAYS`).

```bash
docker compose run -d --no-deps backend celery -A app.worker.celery_app beat --loglevel=info
```

### Without Docker

You need Python 3.11 or 3.12, Node.js 20.19 or newer, [FFmpeg](https://ffmpeg.org/download.html) on the PATH and MongoDB on port 27017. The commands are for PowerShell on Windows. On macOS and Linux, use `.venv/bin/` instead of `.venv\Scripts\` and `cp` instead of `copy`.

**1. Install the backend.** The first line for `torch` gets the smaller version for the processor.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
```

**2. Get the voice model** (29 MB, optional). Without it, speakers are guessed from pauses.

```powershell
.venv\Scripts\python -m scripts.download_speaker_model
```

**3. Start the backend.** The other models are downloaded when they are first used.

```powershell
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**4. Start the website** in a second terminal.

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and choose **Try demo account**, or sign up and upload a recording.

**Optional extras**

- **A separate worker.** With Redis running, processing moves out of the API: `.venv\Scripts\celery -A app.worker.celery_app worker --pool=solo --loglevel=info`
- **Server health on the dashboard.** Make your account an administrator: `.venv\Scripts\python -m scripts.set_admin <your email>`
- **The phone app.** Follow [mobile/README.md](mobile/README.md).

### Optional upgrades

EchoTag works without any of these. Set them in `backend/.env`.

| Upgrade | Settings | Without it |
|---|---|---|
| Answers and notes written by an AI model | `GEMINI_API_KEY` or `OPENAI_API_KEY` | Local models, rules and quotes |
| Better names, places and hiding of personal details | `ENABLE_SPACY_NER=true` and spaCy with `en_core_web_sm` | Text patterns |
| pyannote speaker labels, chosen per upload | `ENABLE_PYANNOTE=true`, `HF_TOKEN` and `pyannote.audio` | The built-in voice model |
| Mood from VADER | `ENABLE_SENTIMENT_MODEL=true` | A word list |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | No emails |
| Slack and Notion | In the website under Settings, or `SLACK_DEFAULT_WEBHOOK_URL` and `NOTION_API_KEY` | Off |

<details>
<summary><b>All main settings</b></summary>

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
| `SPEAKER_MODEL_PATH` | `backend/models/…CAM++.onnx` | Voice model for speaker labels, installed by `scripts.download_speaker_model` |
| `JOB_TTL_DAYS` | `7` | Age at which the scheduled cleanup deletes recordings. It runs only with Celery Beat |
| `USER_MAX_JOBS_PER_DAY` | `100` | Recordings one user can process per day |
| `USER_MAX_STORAGE_MB` | `2048` | Storage one user can fill (MB) |
| `JWT_SECRET` | development value | Signs access tokens. The server refuses to start in production with a weak one |

[`backend/.env.example`](backend/.env.example) lists more of them.

</details>

---

## Known limitations

- **Long recordings take time.** Without a graphics card, expect roughly a third of the recording's length with Whisper `small`. `WHISPER_DEVICE=cuda` is there for NVIDIA cards but hasn't been measured.
- **One speaker per sentence.** If two people talk within the same sentence, it gets one name. Very similar voices can be merged.
- **Chapter titles** are shortened from the summary and can sound clumsy.
- **Action items in the Overview** are one reminder per chapter, not tasks someone agreed to. The Meeting view does look for decisions and tasks. Without an AI key, it does so with key phrases in English.
- **Written library answers with Gemini or OpenAI** haven't been tested with a real key. The quotes have.
- **It is built to run on one server.** Files are on its disk, and request limits are counted per process. Several servers would need shared storage and shared counters.
- **The mobile app** needs a connection to the backend. The published settings are for a phone and computer on the same network, so use them only on a network you trust.
- **There is no public demo.**

---

## License

MIT
