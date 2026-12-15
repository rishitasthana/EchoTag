# EchoTag Verification Status and Handoff Report

**Generated**: `2026-12-09T14:30Z` | **Branch**: `master` (`HEAD`: `75aaaa1`)  
**Policy**: Read-only status & handoff report; no product code modifications; all credentials/tokens/passwords redacted.

---

## 1. Run State

### Active Background Tasks (`manage_task list`)
- **`ac617455-9d09-471e-b33c-c241910dd472/task-5277`** — **RUNNING**
  - **Command**: `verification\.venv\Scripts\python -u scripts/verify.py --full --rebuild`
  - **Started**: `2026-12-09T14:22:24Z` (`run_id`: `20261209T142227Z`)
  - **Current phase**: Passed `FIXTURES-GEN`, `STACK-BOOT` (`24.17s`), `ENV-CONTAINERS`, `ENV-IMAGES`, `ENV-HEALTH-OPENAPI`, `ENV-PYTEST-CLAIM`, `ENV-PROBE-ROOT-CAUSE`, `API-DEMO-COLD-LATENCY` (`0.82s`), `API-AUTH`, `API-DURATION-CAP`, `API-BAD-FILES`; currently in `API-INGEST-CORE` (latest log activity ~5m ago; cold HF cache download + real Whisper/MiniLM/DistilBART processing).
  - **Live Docker state for active run**: All 5 `echotag_verify` containers (`backend-1` healthy, `mongodb-1` healthy, `redis-1` healthy, `worker-1` running, `frontend-1` running) and 5 isolated named volumes (`echotag_verify_mongo_data`, `echotag_verify_redis_data`, `echotag_verify_uploads`, `echotag_verify_watch`, `echotag_verify_hf_cache`) are currently up to support `task-5277`.
- **`ac617455-9d09-471e-b33c-c241910dd472/task-4112`** — **RUNNING** (daemon): `uvicorn app.main:app --host 127.0.0.1 --port 8000` (started `2026-12-09T05:09:30Z`).
- **`ac617455-9d09-471e-b33c-c241910dd472/task-4165`** — **RUNNING** (daemon): `docker desktop start ; while ($true) { Start-Sleep -Seconds 30 }` (started `2026-12-09T05:39:22Z`).

### Latest Completed `verify.py --full` Run
- **Run timestamp**: `20261209T131353Z` (`started`: `2026-12-09T13:13:53.309179+00:00`, `elapsed`: `1466.01s` / `24m29s`).
- **Clean completion**: Finished cleanly through all sections (`Env`, `Fixtures`, `API`, `Quality`, `Security`, `Browser/Axe/Lighthouse`, `Resilience`) and exited `1` because 1 P1 and 3 P2 checks failed.
- **Disk state**: `verification/results.json` and `verification/REPORT.md` are from this complete `20261209T131353Z` run (`task-5277` has not overwritten them yet).
- **Teardown**: `20261209T131353Z` tore down all `echotag_verify` containers and volumes cleanly at completion (`down -v --remove-orphans`). (Current `echotag_verify` containers belong to newly started `task-5277`.)
- **Note on `HEAD` vs `20261209T131353Z`**: Commit `75aaaa1` (`fix(qa): ... VERIFY-API-ASK-SEARCH`) landed **after** `20261209T131353Z`. Therefore `75aaaa1` is verified by host pytest + real MiniLM script (`110 passed`), while full container verification of `75aaaa1` is still running in `task-5277` (unverified end-to-end in Docker until `task-5277` completes).

### Prior Run Interruptions & Timeouts
| Run ID | Cause / Interruption | Checks Affected |
|---|---|---|
| `20261209T105103Z` | `ReadTimeout` (30s/20s) on cold DistilBART CPU chapter merge/edit (`API-SUITE` & cascading/slow `SEC-SUITE`) plus `backend/pipeline/segmentation.py` `IndexError` & `_run_async` Motor loop reuse | `API-INGEST-CORE`, `API-TRANSLATE-HINDI`, `API-LENSES-ALL`, `API-SUITE`, `SEC-SUITE`, `RES-WORKER-KILL`, `RES-SUITE` |
| `20261209T113722Z` | Windows host idle/sleep pause (~46 min `11:47`–`12:33` UTC) during `API-INGEST-CORE` and `timeout=300` on host pytest (`ENV-SUITE`) | `ENV-SUITE`, `API-INGEST-CORE`, `API-RESULTS-INTEGRITY`, `API-LENSES-ALL`, `API-EDIT-PERSISTENCE`, `API-ASK-SEARCH`, `API-KNOWLEDGE-EXPORTS`, plus `API-WS-LIVE` (real `original_path` bug) |
| `20261209T125720Z` | Completed cleanly except 30s client `ReadTimeout` on `PUT /jobs/{id}/chapters` (`merge_next`) cold-loading DistilBART in `backend` | `API-SUITE` |
| `20261209T134121Z` | `ENV-PYTEST-CLAIM` (`pytest.exe tests/ -v`) stalled during a ~38m host pause; cancelled via `manage_task kill`, `echotag_verify` torn down cleanly (`task-5267`). Direct host re-run (`task-5273`, `HF_HUB_OFFLINE=1`) passed `110 passed` in `68.69s`. | `20261209T134121Z` aborted at `ENV-PYTEST-CLAIM` |

---

## 2. Latest Completed Results (`20261209T131353Z`)

- **Summary Counts**: `44 PASS` | `4 FAIL` (`P0=0`, `P1=1`, `P2=3`) | `4 SKIP` | `0 BLOCKED`
- **Recorded Verdict (`results.json`)**: `NOT READY`

### Non-PASS Checks (Separated: Product vs. Environment/Harness/Dependency)

#### A. Product Failures
| ID | Severity | Status | One-Line Reason | Evidence File |
|---|---|---|---|---|
| `API-ASK-SEARCH` | `P1` | `FAIL` | `cit_hits=9/10, sim_ok=9/10, unanswerable_refused=0/3, paraphrased_search=3/3` (stopword fallback matched `"of"`/`"for"` and `"couldn't"` phrasing missed refusal check) | `verification/results.json` |
| `UI-NO-EMOJIS-SRC` | `P2` | `FAIL` | Zero emojis; 2 placeholder hits: `frontend\src\components\TranscriptPanel.jsx:maya`, `frontend\src\pages\AuthPage.jsx:maya` | `verification/results.json` |
| `UI-AXE-ACCESSIBILITY` | `P2` | `FAIL` | 8 serious/critical WCAG violations across `/`, `/upload` (`5 label`, `1 select-name`, contrast, label-content-name-mismatch), `/explore` | `verification/artifacts/20261209T131353Z/axe_violations.json` |

#### B. Dependency / External Environment / Harness Non-PASS Items
| ID | Severity | Status | One-Line Reason | Evidence File |
|---|---|---|---|---|
| `SEC-DEPENDENCY-AUDIT` | `P2` | `FAIL` | `pip_vulns=0 (ok)` (`pip_audit.json`), `npm_high_critical=5` (`axios`, `follow-redirects`, `react-router`, `react-router-dom`, `vite` high advisories) | `verification/artifacts/20261209T131353Z/pip_audit.json`, `verification/artifacts/20261209T131353Z/npm_audit.json` |
| `API-IMPORT-URL-PUBLIC` | `INFO` | `SKIP` | External Wikimedia CDN returned HTTP 403 (`Failed to fetch audio from URL (HTTP 403)`) | `verification/results.json` |
| `API-EXPORT-PDF-LIBREOFFICE` | `INFO` | `SKIP` | `soffice` (LibreOffice headless) is not installed on the Windows host | `verification/results.json` |
| `API-RSS-LOCAL-SSRF-AND-ALLOWLIST` | `INFO` | `SKIP` | Docker host/private-IP HTTP RSS receiver blocked by strict SSRF guard (no unsafe allowlist bypass in product code) | `verification/results.json` |
| `QUAL-WHISPER-SMALL-AND-LLM-CMP` | `INFO` | `SKIP` | `GEMINI_API_KEY` and `OPENAI_API_KEY` unset in `.env.verify`; offline local generator verified instead | `verification/results.json` |

### Remaining P0 and P1 Items (from `20261209T131353Z`)
- **P0**: None (`0`).
- **P1**: `API-ASK-SEARCH` (`unanswerable_refused=0/3`)
  - **Reproduction**:
    1. Upload `verification/fixtures/english_4topics.wav` via `POST /api/v1/upload` and wait for `status == "done"`.
    2. Call `POST /api/v1/jobs/{job_id}/ask` with Bearer JWT and each of:
       - `{"question": "What recipe did Chef Gordon use for French croissants?"}`
       - `{"question": "Who won the 1912 underwater chess olympiad?"}`
       - `{"question": "What was the final score of the Mars colony basketball championship?"}`
    3. On code prior to commit `75aaaa1`, the first and third returned `confidence: 0.5` with fabricated citations matching stopwords (`"for"`, `"of"`), and the second returned `"I couldn't find..."` (`unanswerable_refused=0/3`).
  - **Current state**: Fix committed in `75aaaa1` (`test_qa_unanswerable_regression.py` + real MiniLM check returned `0.15` + `"I cannot find..."` for all 3); Docker end-to-end verification pending `task-5277`.

### Before/After Comparison: `20261209T063800Z` vs `20261209T131353Z`
- **Baseline (`20261209T063800Z`)**: Verdict `NOT READY` (`20 PASS, 26 FAIL [P0=3, P1=21, P2=2], 5 SKIP, 0 BLOCKED`), with `33` cross-tenant/unauth leaks in `verification/artifacts/20261209T063800Z/security_isolation_matrix.json` and `5` Axe violations in `verification/artifacts/20261209T063800Z/axe_violations.json`. Note: `20261209T063800Z` standalone `results.json` was overwritten by subsequent runs; only aggregate counts, artifacts under `verification/artifacts/20261209T063800Z/`, and Part 2 failure IDs fixed per commit are directly evidenced on disk.
- **After Fixes (`20261209T131353Z`)**: Verdict `NOT READY` (`44 PASS, 4 FAIL [P0=0, P1=1, P2=3], 4 SKIP, 0 BLOCKED`).
  - **Fixed (`FAIL -> PASS`)**:
    - P0s: `SEC-ISOLATION-OPENAPI` (`33 leaks -> 0 leaks`), `API-INGEST-CORE` (Celery `sys.path`, Motor closed-loop reuse, default model config), `SEC-SUITE` (unblocked cleanly; all `SEC-*` P0/P1 pass).
    - P1s: `API-DEMO-COLD-LATENCY` (`0.73s`), `API-SHARE-REVOKE`, `SEC-HEADERS-AND-RETRY-AFTER`, `RES-MONGO-FAILURE-FAST` (`503 in 2.52s`), `RES-REDIS-THREAD-FALLBACK`, `RES-WORKER-KILL`, `RES-BACKEND-STARTUP-SWEEP`, `UI-DEMO-BTN-VISIBLE`, `UI-BROWSER-CHROMIUM`/`FIREFOX`/`WEBKIT`, `UI-E2E-XSS-PWA-LIVE`, `API-TRANSLATE-HINDI`, `API-LENSES-ALL`, `API-EDIT-PERSISTENCE`, `API-KNOWLEDGE-EXPORTS`, `API-WS-LIVE`, `ENV-PYTEST-CLAIM` (`109 passed` at `20261209T131353Z`; `110 passed` in `task-5273`).
  - **Newly surfaced once upstream ingest/edit unblocked**: `API-ASK-SEARCH` (`P1`, unanswerable refusal `0/3`).
  - **Unchanged / persistent (P2)**: `SEC-DEPENDENCY-AUDIT` (`npm_high_critical=5`), `UI-NO-EMOJIS-SRC` (`2` `"maya"` placeholder strings), `UI-AXE-ACCESSIBILITY` (`5` -> `8` violations measured as `/explore` and form-control checks ran cleanly).

---

## 3. Quality Measurements (`20261209T131353Z`)

| Metric | Value | Unit / Scope | How Measured & Caveats |
|---|---|---|---|
| WER — English 4-topic TTS (`base`) | `0.0734` | ratio (`0` = perfect) | Levenshtein WER on `english_4topics.wav` (185.138s, Whisper `base` int8 CPU). Clean `pyttsx3` TTS; real noisy speech scores higher. |
| WER — 2-voice Meeting TTS (`base`) | `0.1064` | ratio (`0` = perfect) | Levenshtein WER on `mic_meeting_2voices.wav` (Whisper `base` int8 CPU). Clean SAPI voices. |
| WER — Whisper `small` / live mic | `N/A` | — | Not measured in `20261209T131353Z`; full pipeline used `WHISPER_MODEL_SIZE=base` from `.env.verify`. `QUAL-WHISPER-SMALL-AND-LLM-CMP` was `SKIP`. |
| Chapter Segmentation `Pk` | `0.1429` | ratio (lower = better) | 5s bins comparing pipeline boundaries vs 3 concatenated topic cut points (`44.546s`, `89.222s`, `136.813s`). |
| Chapter Segmentation `WindowDiff` | `0.1429` | ratio (lower = better) | Same 5s bin comparison on `english_4topics.wav`. |
| Chapter Count & Boundary Offsets | `3` vs `4` expected | offsets `[0.96, 38.95, 8.64]` s | Produced 3 chapters instead of 4 (`english_4topics` had 3 true topic switches). |
| Speaker-Turn Accuracy (`2-voice`) | `0` switches detected (`1` speaker) | `6` true switches / `2` voices | Pause-based turn heuristic without `pyannote.audio`; failed to separate consecutive `pyttsx3` voice turns. |
| Pipeline RTF (`base` end-to-end) | `0.679x` (`125.67s / 185.138s`) | stages: `transcribing=15.08s` (`0.081x`), `segmenting=0.50s` (`0.003x`), `summarizing=110.04s` (`0.594x`), `done=0.03s` | Real Docker worker SSE wall-time on host CPU (`20261209T131353Z/sse_stage_timings.json`). Summarization (DistilBART) dominates CPU time. |
| ASR RTF (`base` vs `small`, 30s clip) | `N/A` (`skipped` in `results.json`) | `<1.0` = faster than real-time | Inside `checks_api.py` (`docker compose exec -T backend python -c ...`), `normalized.wav` check or JSON stdout line did not emit `{...}`, falling back to `skipped`. |
| Study MCQ Groundedness (Proxy) | `3/3` | fraction | Key tokens (>3 chars) of correct option present inside cited `[start, end]` transcript span. |
| Study Duplicate-Distractor Rate | `0/3` | fraction | Count of MCQs with `<4` unique lowercased options. |
| Study Cue Card Groundedness (Proxy) | `6/6` | fraction | Answer tokens present inside cited transcript span. |
| Podcast Verbatim Quote Rate | `100.0%` (`3/3`) | target `100%` | Whitespace-normalized case-insensitive substring check against podcast transcript. |
| Ask AI Citation Alignment | `9/10` | fraction | BoW cosine similarity `> 0.15` between answer and top cited snippet (`cit_hits=9/10` within `+/-10s` of topic window). |
| Live-Stream Caption Latency | `N/A` (`median_latency_ms: None`) | ms | In `API-WS-LIVE`, 4 captions arrived during `stop` flush (`captions_count=4`) rather than inside the 50ms `recv()` window during 6s streaming loop. |

---

## 4. Part 2 Change Log (`b0322fd^..75aaaa1`, 16 commits)

| Commit | VERIFY-ID | Files Changed | Regression Test Added | Fail Before / Pass After Evidence |
|---|---|---|---|---|
| `b0322fd` | `VERIFY-SEC-ISOLATION-OPENAPI` | 16 | `backend/tests/test_security_isolation_regression.py` | Verified: leaks dropped `33 -> 0` in live run `20261209T081213Z` & `20261209T131353Z`; regression + `88` pytests passed (`[REDACTED]` pre-compaction record). |
| `fa6d0ee` | `VERIFY-API-INGEST-CORE` | 4 | `backend/tests/test_worker_pipeline_regression.py` | Verified: passed host pytest (`task-5273`) & unblocked worker `pipeline.*` imports in Docker (`API-INGEST-CORE` PASS in `20261209T131353Z`). |
| `c36faa8` | `VERIFY-API-SHARE-REVOKE` | 3 | `backend/tests/test_share_revoke_regression.py` | Verified: passed host pytest (`task-5273`) & `API-SHARE-REVOKE` PASS in `20261209T131353Z`. |
| `6f4a407` | `VERIFY-SEC-HEADERS-AND-RETRY-AFTER` | 3 | `backend/tests/test_security_headers_and_retry_regression.py` | Verified: passed host pytest (`task-5273`) & `SEC-HEADERS-AND-RETRY-AFTER` PASS in `20261209T131353Z`. |
| `4a690d9` | `VERIFY-RES-MONGO-FAILURE-FAST` | 4 | `backend/tests/test_resilience_regression.py` | Verified: passed host pytest (`task-5273`) & `RES-MONGO-FAILURE-FAST` / `RES-REDIS-THREAD-FALLBACK` PASS in `20261209T131353Z`. |
| `4fe39c1` | `VERIFY-API-DEMO-COLD-LATENCY` | 2 | `backend/tests/test_demo_latency_regression.py` | Verified: passed host pytest (`task-5273`) & `/auth/demo` dropped to `0.73s` (`20261209T131353Z`). |
| `5d6b1a7` | `VERIFY-UI-DEMO-BTN-VISIBLE` | 4 | `frontend/tests/ui_regression.test.mjs` | Verified in `20261209T131353Z`: `UI-DEMO-BTN-VISIBLE` & Chromium/Firefox/WebKit PASS (`ui_regression.test.mjs` not re-run in this status pass). |
| `fc67a34` | `VERIFY-API-INGEST-CORE` | 3 | `backend/tests/test_whisper_default_regression.py` | Verified: passed host pytest (`task-5273`). |
| `4ee1d09` | `VERIFY-API-INGEST-CORE` | 3 | `backend/tests/test_worker_motor_loop_regression.py` | Observed this session: FAILED before (`task-4972` prior assertion failed on lingering `_clients`), PASSED after (`4ee1d09`, `task-4972`, `task-5273`) & worker persistence succeeded (`20261209T131353Z`). |
| `6079d1a` | `VERIFY-API-TRANSLATE-HINDI` | 2 | `backend/tests/test_segmentation_merge_regression.py` | Observed this session: FAILED before (`IndexError: list index out of range`, `task-4996`), PASSED after (`task-5006`, `task-5273`) & `API-TRANSLATE-HINDI` PASS (`20261209T131353Z`). |
| `b3e8f51` | `VERIFY-API-LENSES-ALL` | 4 | `backend/tests/test_duration_persistence_regression.py` | Observed this session: FAILED before (`TypeError` + `None == 185.14`, `task-5016`), PASSED after (`task-5032`, `task-5273`) & `API-LENSES-ALL` `mcq=True(3)` PASS (`20261209T131353Z`). |
| `219e861` | `VERIFY-API-SUITE` | 4 | `backend/tests/test_chapter_edit_async_regression.py` | Observed this session: 3/3 FAILED before (`task-5043`), 3/3 PASSED after (`task-5055`, `task-5273`). |
| `1552e3a` | `VERIFY-RES-WORKER-KILL` | 2 | `backend/tests/test_worker_kill_recovery_regression.py` | Observed this session: `ImportError` FAILED before, 2/2 PASSED after (`task-5273`) & `RES-WORKER-KILL` PASS (`20261209T131353Z`). |
| `2c6cd52` | `VERIFY-API-SUITE` | 2 | `backend/tests/test_chapter_edit_async_regression.py` (extended) | Verified in `task-5097`, `task-5273` (`6 passed`) and `API-EDIT-PERSISTENCE` PASS (`20261209T131353Z`). |
| `7475f80` | `VERIFY-API-WS-LIVE` | 3 (also staged `rss_feeds.py`) | `backend/tests/test_live_and_feed_path_regression.py` | Observed this session: FAILED before (`{job_id}\original.wav != original.wav`, `task-5175`), PASSED after (`task-5192`, `task-5273`) & `API-WS-LIVE` `ws_job_final=done` PASS (`20261209T131353Z`). |
| `75aaaa1` | `VERIFY-API-ASK-SEARCH` | 2 | `backend/tests/test_qa_unanswerable_regression.py` | Observed this session: FAILED before (`task-5238`, invented citation with `'score': 0.0`), PASSED after (`task-5245`, `task-5273`) + real MiniLM refused `3/3` (`task-5252`); Docker run pending `task-5277`. |

### Changes Touching Existing Tests, `verification/`, or `docker-compose.verify.yml`
1. **Commit `b0322fd`** (`git show --stat` for tests & verification):
   - `backend/tests/test_phase1.py | 14 +-`
   - `backend/tests/test_phase2.py | 40 ++--`
   - `backend/tests/test_phase4.py | 33 ++--`
   - Newly committed (previously untracked at `67f637a`): `test_phase5_hardening_smoke.py (380)`, `test_phase7_navigation.py (207)`, `test_phase8_speakers_sentiment.py (214)`, `test_phase9_automation.py (534)`, `test_study_exports.py (91)`, `verification/checks_security.py (375)`.
   - **Assessment**: **Justified.** `test_phase1.py`, `test_phase2.py`, and `test_phase4.py` previously called job/export endpoints unauthenticated before `b0322fd` added mandatory owner auth. The diff **added** owner user/JWT headers and explicit `401` assertions; zero assertions, checks, thresholds, or timeouts were removed or loosened.
2. **Uncommitted working-tree changes in `verification/`** (`git diff --stat`):
   - `verification/checks_security.py | 80 +++++++++++++++++++++++------------------` (`+45/-35`):
     - Reordered `SEC-DELETE-CLEANUP` before `SEC-DEPENDENCY-AUDIT`.
     - Added `try/except subprocess.TimeoutExpired` around `pip-audit.exe` (`180s` timeout) and set `SEC-DEPENDENCY-AUDIT` to `SKIP` *only* when `pip-audit` times out AND `npm_high_critical == 0` (currently `FAIL/P2` because `npm_high_critical=5`). **Justified** (Windows `pip-audit` PyPI lookup occasionally exceeded `180s`; avoids crashing the script while keeping `FAIL/P2` whenever any vuln is found).
   - Untracked `verification/checks_api.py` (modified during Part 2 relative to Part 1):
     - `ENV-PYTEST-CLAIM`: added `HF_HUB_OFFLINE=1` env and raised subprocess `timeout=300 -> 600`. **Justified** (avoids slow Hub retries on cached local models across 110 tests).
     - `API-INGEST-CORE`: raised `p_eng` `_poll_job_sse_or_status` `timeout_s=600.0 -> 750.0` (clean-volume cold HF weight download margin; `eng` finished in `125.67s` once cached/downloaded). **Justified.**
     - `API-EDIT-PERSISTENCE` & `API-ASK-SEARCH`: raised `httpx.Client` timeout `30.0 -> 90.0` (line 964 chapter edit) and `30.0 -> 60.0` (line 1023 Ask AI). **Flagged note**: Raising `30.0 -> 90.0` on `PUT /jobs/{id}/chapters` works around cold CPU DistilBART load (~30–40s in `backend`) so the suite doesn't abort; interactive users still experience high latency on their first `merge_next`/`split` call against a cold API server.
   - `verification/docker-compose.verify.yml`: newly created in verification (untracked), not committed cleanly yet; uses `!reset`/`!override` isolation ports (`18000`, `13000`, `27027`, `6390`) and shares `echotag_verify_hf_cache` between `backend` and `worker`.

---

## 5. Security Design Facts

### Authentication Matrix (Observed in `auth.py`, `routes.py`, `api_key.py`, `security.py`, `config.py`)

| Surface | Token / Credential Type | Lifetime | Scope | Main JWT in URL? | Single-Use? | Pytest Coverage (Expired / Wrong-Job / Replay) |
|---|---|---|---|---|---|---|
| `/api/v1/media/{job_id}` & `/audio/{job_id}` | `Bearer` JWT, `?token=` JWT, `X-API-Key` (`read` scope), or `?share_token=` | JWT: `ACCESS_TOKEN_EXPIRE_MINUTES` = `10080` min (7 days); `X-API-Key` / `share_token`: no expiry until revoked | User-scoped (`user_id == job.user_id`) for JWT/API key; single-job read-only for `share_token` | **Yes** (`?token=` supported in `routes.py:626`, `client.js` appends `?token=` for `<audio>`/`<video>` tags) | **No** | Wrong-job/non-owner (`403`) & unauth (`401`): `test_security_isolation_regression.py:110-140`, `test_phase5_hardening_smoke.py`. Expired JWT on `/media`: **no such test in `backend/tests/`** (tested externally in `checks_api.py` `API-AUTH` on `/auth/me`). Revoked share replay: `test_share_revoke_regression.py:58-59` (`404`). |
| `/api/v1/jobs/{job_id}/events` (SSE) | `Bearer` JWT, `?token=` JWT, or `X-API-Key` (`read` scope); `allow_share_token=False` | JWT: 7 days; API key: until revoked | User/owner (`user_id == job.user_id`) | **Yes** (`?token=` supported for `EventSource` in `routes.py:471`, `client.js`) | **No** | Wrong-job (`403`) & unauth (`401`): `test_security_isolation_regression.py:109,140`. Expired JWT on SSE: **no such test in `backend/tests/`**. |
| `/ws/live` & `/api/v1/ws/live` | Query `?token=` JWT, `Authorization: Bearer` JWT, or `api_key` query / `X-API-Key` header (`write` scope) | JWT: 7 days; API key: until revoked | User-scoped (`user_id` + `LIVE_MAX_CONCURRENT_SESSIONS`) | **Yes** (`?token=` is primary WS auth; note backend uvicorn access logs print `?token=<JWT>`) | **No** | Unauth (`4401`): `test_phase10_live_pwa.py:93-101`. Expired JWT / bad token / wrong-scope key replay on `/ws/live`: **no such test in `backend/tests/`** (expired & bad token tested externally in `checks_api.py` `API-WS-LIVE`). |
| `/api/v1/shared/{token}` & `/shared/{token}/audio` | Random opaque `secrets.token_urlsafe(16)` stored on job as `share_token` | No TTL; persists until `DELETE /api/v1/jobs/{job_id}/share` sets `share_token=None` | Single recording (`job`), read-only | No (uses opaque `share_token` in path, not JWT) | **No** | Wrong-job revoke (`403`) & revoked-token replay (`404`): `test_share_revoke_regression.py:51-59`; share read-only view: `test_phase2.py:115`, `test_phase5_hardening_smoke.py`. |
| `X-API-Key` (`etk_...`) | Random `f"etk_{secrets.token_urlsafe(24)}"`, stored only as SHA-256 `key_hash` | No TTL; persists until `DELETE /api/v1/api-keys/{key_id}` (`revoked: True`) | User + explicit scopes (`read`, `write`) + per-key rate limit | No in normal use (`X-API-Key` header; note WS also checks `?api_key=`) | **No** (shown once at `POST /api-keys` creation) | Wrong-user revoke (`404`), scope denial (`403`), rate limit (`429`), and revoked-key replay (`401`): `test_phase9_automation.py:81-145`. |

*Note*: `backend/tests/test_auth.py` validates JWT `exp` presence (`test_jwt_create_and_decode`) and invalid string rejection (`decode_access_token("invalid...") is None`), but **no pytest case in `backend/tests/` currently tests an expired JWT (`exp` in the past)** — expired JWT rejection (`401` / WS rejection) is verified by `verification/checks_api.py` (`API-AUTH`, `API-WS-LIVE`).

### Default-Deny & Public Allowlist
- **Enforcement mechanism**: FastAPI dependencies `require_current_user` (Bearer JWT or `X-API-Key` with HTTP-method scope `read`/`write`, raising `401`/`403`), `require_job_owner` (`404`/`403` checking `job["user_id"] == current_user["user_id"]`), and `resolve_authorized_job` (`401`/`403`/`404` for media/SSE/exports) protect every private resource route explicitly; endpoints without auth return `401` by default, while `GET /jobs` uses optional `get_current_user` and returns `{"jobs": []}` when unauthenticated (`routes.py:676-677`).
- **Measured public GET allowlist (`20261209T131353Z/public_routes_allowlist.json`)**:
  1. `GET /health`
  2. `GET /api/v1/evaluation`
  3. `GET /api/v1/jobs` (returns `{"jobs": []}` with zero user data when unauthenticated)
  - Public `POST`/share routes outside GET allowlist: `/api/v1/auth/signup`, `/api/v1/auth/login`, `/api/v1/auth/demo`, `/api/v1/shared/{token}`, `/api/v1/shared/{token}/audio`.

### OpenAPI-Driven Cross-User & Auth Isolation Test (`SEC-ISOLATION-OPENAPI`)
- **Result (`20261209T131353Z/security_isolation_matrix.json`)**: `77` OpenAPI operations inspected; **`45` unique resource-bearing endpoint templates checked (`141` total HTTP probes across User B, unauthenticated, and garbage JWT)** -> **`0` leaks**.

---

## 6. Docker and Models

### `.dockerignore` Contents (`c:\Users\astha\Desktop\EchoTag\.dockerignore`, verbatim lines 1–14)
```text
.git
.env
backend/.env
backend/.venv
backend/__pycache__
backend/.pytest_cache
backend/.ruff_cache
backend/uploads
**/__pycache__
*.pyc
frontend/node_modules
frontend/dist
verification
node_modules
```
- **Confirmed excluded from root `Dockerfile` build context**: `.env`, `backend/.env`, `backend/.venv`, `frontend/node_modules`, `node_modules`, `backend/uploads`, `verification/` (which also excludes `verification/.env.verify`), and `.git`.
- **Gap observed**: `docker-compose.yml` builds `frontend` with `context: ./frontend` (`frontend/Dockerfile`), and **`frontend/.dockerignore` does not exist** (`Test-Path frontend/.dockerignore == False`), so `frontend/node_modules` and `frontend/dist` are not ignored during standalone `frontend` service context copy.

### Image Build, Weights & Runtime Downloads
- **Built image sizes (`20261209T131353Z/docker_images.txt`)**: `echotag_verify-backend:latest` = `3.76GB`, `echotag_verify-worker:latest` = `3.76GB`, `echotag_verify-frontend:latest` = `106MB` (base images: `mongo:7` `1.18GB`, `redis:7-alpine` `60.7MB`).
- **Baked during build (`Dockerfile`)**: Only Node frontend `dist/` bundle (`./static`), `ffmpeg` + CPU `torch` + `requirements.txt`, and NLTK tokenizers (`punkt_tab`, `punkt`).
- **Downloaded at runtime (NOT baked into Docker image)**:
  - `faster-whisper` (`small` default in `config.py`/`docker-compose.yml`, `base` in `.env.verify`, `tiny` for `/ws/live`)
  - `sentence-transformers/all-MiniLM-L6-v2` (segmentation, Q&A, semantic search, related chapters)
  - `sshleifer/distilbart-cnn-12-6` (chapter summarization & interactive chapter merge/split)
- **Persistence & offline note**: `verification/docker-compose.verify.yml` mounts shared named volume `echotag_verify_hf_cache:/root/.cache/huggingface` across `backend` and `worker` (and `219e861` loads cached `all-MiniLM-L6-v2` and `distilbart-cnn-12-6` with `local_files_only=True` first), whereas root `docker-compose.yml` only mounts `echotag_uploads:/app/uploads` (so model weights re-download per recreated container unless a HuggingFace cache volume is added).
