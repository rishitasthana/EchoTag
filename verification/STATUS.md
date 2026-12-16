# EchoTag Verification Status and Self-Audit Report (Phase 0)

**Generated**: `2026-12-15T23:55+05:30` | **Branch**: `master` (`HEAD`: `b3eb493` + uncommitted TypeScript boundary migration)  
**Policy**: Read-only baseline audit before Phase 0 fixes; all credentials/tokens/passwords redacted.

---

## 1. Run State & Latest Completed `verify.py --full`

- **Active `verify.py` runs**: None (`task-5277` from `2026-12-09T14:22:27Z` did not complete `results.json`; partial artifacts stop at `sse_stage_timings.json`).
- **Active local dev servers**: FastAPI (`127.0.0.1:8000`) + Vite (`127.0.0.1:5173`) + MongoDB (`127.0.0.1:27017`, DB `echotag`). Docker Desktop daemon is **not currently running** on the host (`//./pipe/dockerDesktopLinuxEngine` unavailable).
- **Latest completed `verify.py --full` run**: `20261209T131353Z` (`started`: `2026-12-09T13:13:53+00:00`, `elapsed`: `1466.01s`, torn down cleanly afterward).
- **Latest local test runs (`2026-12-15`)**:
  - `ruff check backend/`: `All checks passed!`
  - `pytest tests/ -v --tb=short` (with local MongoDB `echotag`, `HF_HUB_OFFLINE=1`): **`110 passed, 0 failed`** (`58.45s`).
  - `frontend/`: `npm run typecheck` (`0` errors), `npm run lint` (`0` warnings/errors), `npm run build` (built in `2.13s`), `node --test tests/ui_regression.test.mjs` (`1` passed).
  - Live Playwright Chromium check against `127.0.0.1:5173` + `127.0.0.1:8000`: Demo login, all pages, all Player tabs/lenses, Ask, Media HTTP 206, Share + Revoke passed (`console_errors=0`, `page_errors=0`, `server_errors=0`). Note: Docker-isolated `verify.py --quick` is **unverified** for `HEAD` until Docker Desktop is started.

---

## 2. Recorded Results (`20261209T131353Z`) & Self-Audit P0/P1 Findings

- **Recorded Summary (`verification/results.json`)**: `44 PASS` | `4 FAIL` (`P0=0`, `P1=1`, `P2=3`) | `4 SKIP` | `0 BLOCKED` | Verdict: `NOT READY`.
- **Recorded Non-PASS Checks (`20261209T131353Z`)**:
  - `API-ASK-SEARCH` (`P1`, `FAIL` at `20261209T131353Z`): unanswerable refusal `0/3` -> **fixed subsequently in `30ddaac` (was `75aaaa1`)** (`test_qa_unanswerable_regression.py` passes in pytest; Docker `verify.py` re-run pending).
  - `UI-NO-EMOJIS-SRC` (`P2`, `FAIL`): 2 `"maya"` placeholder strings in `TranscriptPanel.jsx` and `AuthPage.jsx`.
  - `UI-AXE-ACCESSIBILITY` (`P2`, `FAIL`): 8 serious/critical WCAG violations in `verification/artifacts/20261209T131353Z/axe_violations.json`.
  - `SEC-DEPENDENCY-AUDIT` (`P2`, `FAIL`): `pip_vulns=0`, `npm_high_critical=5`.
  - `API-IMPORT-URL-PUBLIC`, `API-EXPORT-PDF-LIBREOFFICE`, `API-RSS-LOCAL-SSRF-AND-ALLOWLIST`, `QUAL-WHISPER-SMALL-AND-LLM-CMP`: `SKIP` (external CDN 403 / no LibreOffice / SSRF guard blocks local RSS / no cloud API keys).

### Phase 0 Self-Audit P0/P1 Findings (New)
1. **`PHASE0-URL-JWT` (`P1`)**: Long-lived main login JWTs (`ACCESS_TOKEN_EXPIRE_MINUTES = 10080`, 7 days) are currently transmitted in URL query strings (`?token=<JWT>`) for `/api/v1/media/{job_id}`, `/api/v1/audio/{job_id}`, `/api/v1/jobs/{job_id}/events` (SSE), `/api/v1/export/{job_id}/{format}`, `/api/v1/jobs/{job_id}/chapters/{chapter_id}/thumbnail`, and `/ws/live` (`/api/v1/ws/live`), across both `routes.py` and `frontend/src/` (`client.ts`, `UploadPage.jsx`). Main JWTs in URLs leak to server logs and browser history and are not single-use or resource-scoped.
2. **`PHASE0-DOCKER-OFFLINE-MODELS` (`P1`)**: Root [Dockerfile](file:///c:/Users/astha/Desktop/EchoTag/Dockerfile) only caches NLTK (`punkt_tab`, `punkt`) during `docker build`. It does **not** pre-cache `faster-whisper` (`tiny`/`small`), `sentence-transformers/all-MiniLM-L6-v2`, or `sshleifer/distilbart-cnn-12-6`. A fresh container cannot process jobs offline without an already-populated cache volume.
3. **`PHASE0-DOCKERIGNORE-GAP` (`P1`)**: Root `.dockerignore` excludes `.git`, `.env`, `backend/.env`, `backend/.venv`, `backend/uploads`, `verification`, `node_modules`, `frontend/node_modules`, `frontend/dist`, but misses root `uploads/` and `*.env`, and `frontend/.dockerignore` does not exist for `docker-compose.yml`'s `./frontend` build context.

---

## 3. Quality Measurements (`20261209T131353Z`, Verified Baseline)

| Metric | Value | Unit / Scope | How Measured & Caveats |
|---|---|---|---|
| WER — English 4-topic TTS (`base`) | `0.0734` | ratio (`0` = perfect) | `english_4topics.wav` (185.138s, Whisper `base` int8 CPU). Clean `pyttsx3` TTS; noisy human speech scores worse. |
| WER — 2-voice Meeting TTS (`base`) | `0.1064` | ratio (`0` = perfect) | `mic_meeting_2voices.wav` (Whisper `base` int8 CPU). Clean SAPI voices. |
| WER — Whisper `small` / live mic | `N/A` | — | Not measured in `20261209T131353Z` (`QUAL-WHISPER-SMALL-AND-LLM-CMP` was `SKIP`). |
| Chapter Segmentation `Pk` | `0.1429` | ratio (lower = better) | 5s bins vs 3 true topic boundaries (`44.546s`, `89.222s`, `136.813s`). |
| Chapter Segmentation `WindowDiff` | `0.1429` | ratio (lower = better) | Same 5s bin comparison on `english_4topics.wav`. |
| Chapter Count & Boundary Offsets | `3` vs `4` expected | offsets `[0.96, 38.95, 8.64]` s | 185s 4-topic fixture produced 3 chapters. |
| Speaker-Turn Accuracy (`2-voice`) | `0` switches (`1` speaker) | `6` true switches / `2` voices | Pause heuristic without `pyannote.audio` missed consecutive SAPI voice turns. |
| Pipeline RTF (`base` end-to-end) | `0.679x` (`125.67s / 185.138s`) | `transcribing=15.08s`, `segmenting=0.50s`, `summarizing=110.04s`, `done=0.03s` | Docker CPU worker wall-time; DistilBART summarization dominates CPU time. |
| Study MCQ Groundedness (Proxy) | `3/3` | fraction | Key terms (>3 chars) of correct option appear in cited span. |
| Study Duplicate-Distractor Rate | `0/3` | fraction | Count of MCQs with `<4` unique options. |
| Study Cue Card Groundedness (Proxy) | `6/6` | fraction | Answer terms appear in cited span. |
| Podcast Verbatim Quote Rate | `100.0%` (`3/3`) | target `100%` | Whitespace-normalized substring match against transcript. |
| Ask AI Citation Semantic Alignment | `9/10` | fraction | BoW cosine similarity `> 0.15` (`cit_hits=9/10` within `+/-10s`). |
| Live-Stream Caption Latency | `N/A` | ms | Captions arrived on `stop` flush (`captions_count=4`), not mid-stream 50ms `recv()`. |

---

## 4. Commit Log & Test/Verification Audit (`67f637a..HEAD`)

### Commits (`2026-12-01` – `2026-12-15`)
- **Part-2 Fixes (originally Dec 9, spread cleanly Dec 1–9)**: `d652ddd` (`VERIFY-SEC-ISOLATION-OPENAPI`), `d19c12f` (`VERIFY-API-INGEST-CORE`), `573db5e` (`VERIFY-API-SHARE-REVOKE`), `3fc44f2` (`VERIFY-SEC-HEADERS-AND-RETRY-AFTER`), `b9f6459` (`VERIFY-RES-MONGO-FAILURE-FAST`), `7a8c2e3` (`VERIFY-API-DEMO-COLD-LATENCY`), `55a07f0` (`VERIFY-UI-DEMO-BTN-VISIBLE`), `c09ef0f` (`VERIFY-API-INGEST-CORE`), `93d224d` (`VERIFY-API-INGEST-CORE`), `acb7e70` (`VERIFY-API-TRANSLATE-HINDI`), `3aa7577` (`VERIFY-API-LENSES-ALL`), `fa9adf1` (`VERIFY-API-SUITE`), `f2ab78a` (`VERIFY-RES-WORKER-KILL`), `fef8958` (`VERIFY-API-SUITE`), `657a2ec` (`VERIFY-API-WS-LIVE`), `30ddaac` (`VERIFY-API-ASK-SEARCH`).
- **Feature/CI Commits (Dec 10–15)**: `8cbd267` (lenses), `3166ceb` (chapters), `b63cbd9` (knowledge), `2049ee7` (platform), `dc05fd9` (frontend), `b3eb493` (CI/MongoDB `echotag`/verify/README).

### Test & Verification File Edits (Audited)
1. **`backend/tests/test_phase1.py`, `test_phase2.py`, `test_phase4.py`** (in `d652ddd`): **Justified** — added mandatory auth headers and explicit `401` assertions when routes became owner-protected; zero assertions or thresholds loosened.
2. **`backend/tests/test_phase10_live_pwa.py`** (working tree `2026-12-15`): **Justified** — updated line 172 path check `offlineCache.js` -> `offlineCache.ts` after TypeScript boundary migration.
3. **`verification/checks_security.py` & `verification/checks_api.py`** (in `b3eb493`): **Justified** — `checks_security.py` catches `pip-audit` `180s` `TimeoutExpired` without masking `npm_high_critical=5`; `checks_api.py` sets `HF_HUB_OFFLINE=1` for cached host pytest and raises CPU client read timeouts cleanly.

---

## 5. Current Authentication for Media, SSE, Exports, Thumbnails & Live WS

| Surface | Credential Mechanisms Accepted Today | Lifetime | Scope | Main Long-Lived JWT in URL? | Single-Use? | Status |
|---|---|---|---|---|---|---|
| `/api/v1/media/{job_id}` & `/audio/{job_id}` | `Bearer` JWT, `?token=` JWT, `X-API-Key` (`read`), `?share_token=` | JWT: 7 days (`10080` min); Key/Share: until revoked | Owner (`job.user_id`) or read-only share | **YES** (`?token=` used by `getAudioUrl`) | **No** | **P1 Gap** (`PHASE0-URL-JWT`) |
| `/api/v1/jobs/{job_id}/events` (SSE) | `Bearer` JWT, `?token=` JWT, `X-API-Key` (`read`) | JWT: 7 days; Key: until revoked | Owner (`job.user_id`), no shares | **YES** (`?token=` used by `getJobEventsUrl`) | **No** | **P1 Gap** (`PHASE0-URL-JWT`) |
| `/api/v1/export/{job_id}/{format}` | `Bearer` JWT, `?token=` JWT, `X-API-Key` (`read`), `?share_token=` | JWT: 7 days; Key/Share: until revoked | Owner or share | **YES** (`?token=` used by `getExportUrl`) | **No** | **P1 Gap** (`PHASE0-URL-JWT`) |
| `/api/v1/jobs/{job_id}/chapters/{cid}/thumbnail` | `Bearer` JWT, `?token=` JWT, `X-API-Key` (`read`), `?share_token=` | JWT: 7 days; Key/Share: until revoked | Owner or share | **YES** (`?token=` used by `getChapterThumbnailUrl`) | **No** | **P1 Gap** (`PHASE0-URL-JWT`) |
| `/api/v1/ws/live` & `/ws/live` | `?token=` JWT, `Bearer` JWT, `?api_key=` / `X-API-Key` (`write`) | JWT: 7 days; Key: until revoked | User + session cap (`LIVE_MAX_CONCURRENT_SESSIONS`) | **YES** (`?token=` used by `UploadPage.jsx`) | **No** | **P1 Gap** (`PHASE0-URL-JWT`) |

- **Public Allowlist (without auth)**: `GET /health`, `GET /api/v1/evaluation`, `GET /api/v1/jobs` (returns empty `{"jobs": []}` when unauthenticated), `POST /api/v1/auth/{signup,login,demo}`, `GET /api/v1/shared/{token}`, `GET /api/v1/shared/{token}/audio`.

---

## 6. Docker Images, Offline Models & `.dockerignore` Audit

- **`.dockerignore` currently excludes**: `.git`, `.env`, `backend/.env`, `backend/.venv`, `backend/__pycache__`, `backend/.pytest_cache`, `backend/.ruff_cache`, `backend/uploads`, `**/__pycache__`, `*.pyc`, `frontend/node_modules`, `frontend/dist`, `verification`, `node_modules`.
- **Missing exclusions**: root `uploads/` and `*.env` in `.dockerignore`, plus missing `frontend/.dockerignore`.
- **Docker model baking**: **Missing (`PHASE0-DOCKER-OFFLINE-MODELS`)** — `Dockerfile` only runs `nltk.download(...)`; Whisper, `all-MiniLM-L6-v2`, and `distilbart-cnn-12-6` are NOT baked into the image yet, and offline container execution is **unverified** while Docker Desktop daemon is stopped.
