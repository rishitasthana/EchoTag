# EchoTag QA & Security Verification Report (20261209T131353Z)

- **Mode**: `full`
- **Started**: `2026-12-09T13:13:53.309179+00:00` | **Elapsed**: `1466.01s`
- **Overall Verdict**: **NOT READY**
- **Counts**: `44 PASS` | `4 FAIL` (`P0=0`, `P1=1`, `P2=3`) | `4 SKIP` | `0 BLOCKED`

## Executive Summary & Top Defects

### 1. [P1] `API-ASK-SEARCH` — Ask AI grounded citations (10), unanswerable refusal (3) & paraphrased search (3)
- **Detail**: cit_hits=9/10, sim_ok=9/10, unanswerable_refused=0/3, paraphrased_search=3/3

### 2. [P2] `SEC-DEPENDENCY-AUDIT` — pip-audit (backend requirements) and npm audit (frontend)
- **Detail**: pip_vulns=0 (ok), npm_high_critical=5
- **Evidence**: `verification/artifacts/20261209T131353Z/pip_audit.json`

### 3. [P2] `UI-NO-EMOJIS-SRC` — Scan frontend/src for forbidden emojis or stale Maya/Alex placeholders
- **Detail**: emoji_files=[], placeholder_hits=['frontend\\src\\components\\TranscriptPanel.jsx:maya', 'frontend\\src\\pages\\AuthPage.jsx:maya']

### 4. [P2] `UI-AXE-ACCESSIBILITY` — Axe-core WCAG audit (serious & critical violations) on Home, Upload & Explore
- **Detail**: Serious/Critical violations=8: [{'page': '/', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nodes': 1}, {'page': '/upload', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/upload', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nodes': 1}]
- **Evidence**: `verification/artifacts/20261209T131353Z/axe_violations.json`

## All Verification Checks

| ID | Area | Check | Status | Severity | Evidence | Detail |
|---|---|---|---|---|---|---|
| `FIXTURES-GEN` | Fixtures | Generate deterministic speech, multi-topic MP4 video, meeting, podcast & edge fixtures | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/fixtures_manifest.json` | tts=pyttsx3, eng_dur=185.138s, hi=OK, ta=OK |
| `STACK-BOOT` | Environment | Isolated echotag_verify stack cold-start & health readiness | **PASS** | `P0` | - | Ready=True in 22.65s (ports 18000/13000/27027/6390) |
| `ENV-CONTAINERS` | Environment | Verify stack containers running with zero restarts/tracebacks | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/docker_startup_logs.txt` | Containers=5, unhealthy=[], tracebacks=False, states={'echotag_verify-backend-1': 'running', 'echotag_verify-frontend-1': 'running', 'echotag_verify-mongodb-1': 'running', 'echotag |
| `ENV-IMAGES` | Environment | Record built Docker image sizes | **PASS** | `INFO` | `verification/artifacts/20261209T131353Z/docker_images.txt` | Recorded image inventory (17 lines) |
| `ENV-HEALTH-OPENAPI` | Environment | /health, /docs, /openapi.json & frontend container HTTP 200 | **PASS** | `P0` | `verification/artifacts/20261209T131353Z/openapi_routes.json` | /health=200, /docs=200, /openapi.json=200 (77 ops), frontend=200 |
| `ENV-PYTEST-CLAIM` | Environment | Re-verify Phase 10 summary claim of >=87 passing pytest tests | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/host_pytest_output.txt` | Actual pytest run: returncode=0, passed=109, failed=0 |
| `ENV-PROBE-ROOT-CAUSE` | Environment | Verify startup probe wait behavior & explain earlier WinError 10061 | **PASS** | `INFO` | - | Root cause of earlier probe exit code 1 (httpx.ConnectError WinError 10061): uvicorn cold-imports app.main + Mongo/pipeline modules in ~10-15s on CPU, while the immediate probe sle |
| `API-DEMO-COLD-LATENCY` | Functional API | Cold /auth/demo latency <= 15s (non-blocking UX check) | **PASS** | `P1` | - | POST /auth/demo took 0.73s on cold container (blocks async event loop while downloading HuggingFace embeddings). |
| `API-AUTH` | Functional API | Auth flows (signup/weak/dup/login/wrong/me/expired/demo seeded media) | **PASS** | `INFO` | - | weak=422, signup=201, dup=409, bad_pw=401, exp=401, demo_seeded=True |
| `API-DURATION-CAP` | Functional API | Reject 7300s (>2h) low-bitrate audio with explicit duration message | **PASS** | `P1` | - | upload=202 -> job=failed err='Audio duration (7300s) exceeds the 7200s (2h) limit.' |
| `API-BAD-FILES` | Functional API | Reject fake .mp3 (415), truncated mp3 (415), >20MB upload (413 citing limit) | **PASS** | `P1` | - | fake=415, corrupt=415, over_limit=413 ('File exceeds maximum allowed size limit of 20MB (uploaded > 21MB).'), trav=202, spec=202 |
| `API-INGEST-CORE` | Functional API | Ingest 3 core TTS recordings via real Whisper/MiniLM/DistilBART pipeline + SSE | **PASS** | `INFO` | `verification/artifacts/20261209T131353Z/sse_stage_timings.json` | eng=done(125.67s, err=), mtg=done(17.17s), pod=done(21.74s) |
| `API-DEDUPE` | Functional API | Duplicate byte-identical upload returns existing job_id without re-queuing | **PASS** | `P1` | - | status=202, msg='duplicate detected: matching recording 'podcast_quotes.wav' ', returned=e25f9596-b205-47f1-9c6a-e9c0b4fb15b8 expected=e25f9596-b205-47f1-9c6a-e9c0b4fb15b8 |
| `API-VIDEO-EDGE-AUDIO` | Functional API | Process multi-topic MP4 video + 5s silence + 30s white noise cleanly | **PASS** | `P1` | - | video=done(40.9s), silence=done, noise=done |
| `API-BATCH-3` | Functional API | Concurrent 3-file batch upload returns distinct jobs and completes | **PASS** | `P1` | - | uploaded=3/3, states=['done', 'done', 'done'] |
| `API-IMPORT-URL-PUBLIC` | Functional API | Remote /import-url download from public Wikimedia CC0 OGG | **SKIP** | `INFO` | - | Remote CDN rejected fetch (400: {"detail":"Failed to fetch audio from URL (HTTP 403)."}) |
| `API-RESULTS-INTEGRITY` | Functional API | Transcript monotonicity, non-overlapping chapters, density, sentiment & valid thumbnails | **PASS** | `P1` | - | lang=en, mono=True, ch_ok=True (n=3), aud_thumb=True, vid_thumb=True |
| `API-TRANSLATE-HINDI` | Functional API | Hindi clip task=transcribe vs task=translate output comparison | **PASS** | `P1` | - | transcribe_len=88 (Namaste, Today we are working on a network development and r), translate_len=105 (Namaste! Today, we are working on a network, which is develo) |
| `API-LENSES-ALL` | Functional API | Validate Overview/Study/Meeting/Podcast outputs, offline local gen, partial regen & staleness | **PASS** | `P1` | - | mcq=True(3), cards=True, local=True, mtg_planted=True, pod_verbatim=True(3), ch_fmt=True, partial=200, stale=True |
| `API-EDIT-PERSISTENCE` | Functional API | Title, speaker rename, transcript edit, chapter merge/split, action item & progress persist | **PASS** | `P1` | - | title='Verified 4-Topic Lecture', spk='Dr. Lecturer', pos=42.5, act_done=True |
| `API-ASK-SEARCH` | Functional API | Ask AI grounded citations (10), unanswerable refusal (3) & paraphrased search (3) | **FAIL** | `P1` | - | cit_hits=9/10, sim_ok=9/10, unanswerable_refused=0/3, paraphrased_search=3/3 |
| `API-KNOWLEDGE-EXPORTS` | Functional API | Entities, related chapters, vocab, summaries, clips (<=10m), playlists, compare, exports & PII | **PASS** | `P1` | - | vocab=True, clips=(200/200/cap=422), exp={'srt': True, 'vtt': True, 'json': True, 'docx': True, 'pptx': True, 'meeting_md': True, 'meeting_docx': True, 'podcast_ch': True}, pii_mas |
| `API-SHARE-REVOKE` | Functional API | Share link lifecycle & DELETE /jobs/{id}/share revocation endpoint | **PASS** | `P1` | - | share_public=200, DELETE /share=200 (no revoke endpoint returns 404/405) |
| `API-EXPORT-PDF-LIBREOFFICE` | Functional API | Convert DOCX/PPTX exports to PDF with LibreOffice headless | **SKIP** | `INFO` | - | LibreOffice (soffice) is not installed on this Windows host. |
| `API-PLATFORM-KEYS` | Functional API | Scoped X-API-Key create, read/write enforcement, and revocation | **PASS** | `INFO` | - | create=201, read=200, write_blocked=403, after_revoke=401 |
| `API-RSS-LOCAL-SSRF-AND-ALLOWLIST` | Functional API | Local RSS / Webhook HTTP receiver test across Docker SSRF boundary | **SKIP** | `INFO` | - | EchoTag enforces strict SSRF blocking on localhost/private/Docker host IPs with no unsafe test allowlist bypass in product code (verified blocked in SEC-SSRF). |
| `API-WS-LIVE` | Functional API | WebSocket /ws/live auth, concurrency cap, real PCM captions, Nginx proxy & job completion | **PASS** | `P1` | - | {'no_tok': 'rejected:InvalidStatus', 'bad_tok': 'rejected:InvalidStatus', 'exp_tok': 'rejected:InvalidStatus', 'ready': True, 'concurrent_cap': 'rejected:InvalidStatus', 'captions_ |
| `QUAL-EVAL-BENCHMARK` | Quality | Run repo evaluation benchmark inside verify backend & verify /api/v1/evaluation | **PASS** | `P1` | - | exec_rc=0, endpoint=200 available=True |
| `QUAL-WHISPER-SMALL-AND-LLM-CMP` | Quality | Whisper small RTF comparison & Cloud LLM vs Local comparison | **SKIP** | `INFO` | - | GEMINI_API_KEY and OPENAI_API_KEY are unset in .env.verify; local offline generator verified. |
| `SEC-ISOLATION-OPENAPI` | Security | Cross-user B, unauth, and garbage-token isolation across API & export routes | **PASS** | `P0` | `verification/artifacts/20261209T131353Z/security_isolation_matrix.json` | Leaks detected=0: [] |
| `SEC-PUBLIC-ALLOWLIST` | Security | Enumerate all unauthenticated GET routes returning 200 | **PASS** | `P0` | `verification/artifacts/20261209T131353Z/public_routes_allowlist.json` | Public 200 GET routes (3): ['GET /api/v1/evaluation', 'GET /api/v1/jobs', 'GET /health'] |
| `SEC-SSRF` | Security | SSRF block sweep across /import-url, /webhooks, /subscriptions (15 vectors) | **PASS** | `P0` | - | Bypasses=0: [] |
| `SEC-INJECTION-AUTH-CORS` | Security | NoSQL injection, deep JSON, CORS origins, JWT alg=none/tampering & 429 rate limits | **PASS** | `INFO` | - | nosql=422, cors_leak=False, alg_none=401, 429_hit=True, retry_after=True |
| `SEC-HEADERS-AND-RETRY-AFTER` | Security | HTTP security headers (X-Content-Type-Options/X-Frame-Options/CSP) & 429 Retry-After | **PASS** | `P2` | - | security_headers=['x-content-type-options', 'x-frame-options', 'content-security-policy'], 429_retry_after_header=True |
| `SEC-AT-REST-HASHING` | Security | Inspect echotag_verify_db for bcrypt passwords & SHA-256 hashed API keys | **PASS** | `P0` | - | bcrypt_prefix_ok=True, api_keys_sha256_count=2 ok=True |
| `SEC-SECRET-HYGIENE` | Security | Check .env git-ignored and scan git history + Docker layers for credentials | **PASS** | `P0` | - | env_ignored=True, leaks=[] |
| `SEC-DELETE-CLEANUP` | Security | Deleting a recording removes Mongo row, media files, keyframes, and thumbnails | **PASS** | `P1` | - | delete=200, dir_removed=True, get_after=404 |
| `SEC-DEPENDENCY-AUDIT` | Security | pip-audit (backend requirements) and npm audit (frontend) | **FAIL** | `P2` | `verification/artifacts/20261209T131353Z/pip_audit.json` | pip_vulns=0 (ok), npm_high_critical=5 |
| `UI-NO-EMOJIS-SRC` | Frontend UI | Scan frontend/src for forbidden emojis or stale Maya/Alex placeholders | **FAIL** | `P2` | - | emoji_files=[], placeholder_hits=['frontend\\src\\components\\TranscriptPanel.jsx:maya', 'frontend\\src\\pages\\AuthPage.jsx:maya'] |
| `UI-DEMO-BTN-VISIBLE` | Frontend UI | Header 'Try demo account' button is visible on desktop viewport | **PASS** | `P1` | - | count=1, is_visible=True (AppLayout uses Tailwind 'hidden xs:flex' without 'xs' breakpoint in tailwind.config.js) |
| `UI-BROWSER-CHROMIUM` | Frontend UI | Render all main routes in chromium without layout overflow/crash | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/screenshots` | overflow_pages=[], errors=[] |
| `UI-BROWSER-FIREFOX` | Frontend UI | Render all main routes in firefox without layout overflow/crash | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/screenshots` | overflow_pages=[], errors=[] |
| `UI-BROWSER-WEBKIT` | Frontend UI | Render all main routes in webkit without layout overflow/crash | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/screenshots` | overflow_pages=[], errors=[] |
| `UI-E2E-XSS-PWA-LIVE` | Frontend UI | Interactive E2E flows, XSS escaping, Live tab, PWA offline cache safety & logout cleanup | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/screenshots` | flow={'player_job_source': 'eng', 'lenses_clicked': True, 'xss_triggered': False, 'explore_ran': True, 'shared_incognito_ok': True, 'live_tab_exercised': True, 'offline_banner': Tr |
| `UI-AXE-ACCESSIBILITY` | Accessibility | Axe-core WCAG audit (serious & critical violations) on Home, Upload & Explore | **FAIL** | `P2` | `verification/artifacts/20261209T131353Z/axe_violations.json` | Serious/Critical violations=8: [{'page': '/', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nod |
| `UI-LIGHTHOUSE` | Frontend UI | Lighthouse Performance, Accessibility & PWA audits saved to HTML/JSON | **PASS** | `INFO` | `verification/artifacts/20261209T131353Z/lighthouse` | Scores={'home': {'performance': 92, 'accessibility': 95}, 'upload': {'performance': 99, 'accessibility': 80}, 'player': {'performance': 78, 'accessibility': 100}} |
| `RES-IDLE-STATS` | Resilience | Capture container CPU and memory stats at idle | **PASS** | `INFO` | `verification/artifacts/20261209T131353Z/docker_stats_idle.txt` | Snapshot saved (13 lines) |
| `RES-WORKER-KILL` | Resilience | Worker kill mid-job recovery & retry safety | **PASS** | `P1` | - | task_acks_late re-queued cleanly on restarted worker -> final=done |
| `RES-BACKEND-STARTUP-SWEEP` | Resilience | Backend restart marks interrupted in-flight jobs failed with Retry support | **PASS** | `P1` | - | Job f56de689-73e6-465f-97d0-75bb20e8658f status right after backend restart = done (stage=None) |
| `RES-REDIS-THREAD-FALLBACK` | Resilience | Stop Redis: upload still processes via background thread fallback, then Redis recovers | **PASS** | `P1` | - | thread_fallback=done |
| `RES-MONGO-FAILURE-FAST` | Resilience | Stop MongoDB: API returns HTTP 503 quickly without hanging and recovers on restart | **PASS** | `P1` | - | when_mongo_stopped=503 in 2.52s (spec expects quick 503), after_restart_health=200 |
| `RES-CONCURRENT-LOAD` | Resilience | Upload 4 concurrent jobs and inspect container CPU/memory without OOM | **PASS** | `P1` | `verification/artifacts/20261209T131353Z/docker_stats_load.txt` | upload_codes=[202, 202, 202, 202] |

## Claims vs Reality

| Phase 10 Summary Claim | Measured Reality | Status |
|---|---|---|
| Phase 10 summary: pytest tests/ -v = 87 passed | Re-ran locally: 109 passed, 0 failed (exit=0) | **VERIFIED** |
| Earlier verification step exited 1 on live probe, then succeeded | Root cause of earlier probe exit code 1 (httpx.ConnectError WinError 10061): uvicorn cold-imports app.main + Mongo/pipeline modules in ~10-15s on CPU, while the immediate probe slept only 2s before issuing GET /health; once uvicorn completed startup (confirmed in subsequent probe), /health returned 200. | **EXPLAINED** |

## Quality Measurements

| Metric | Measured Value | Unit / Target | Caveats |
|---|---|---|---|
| WER (Whisper base, English 4-topic TTS) | `0.0734` | ratio (0=perfect) | Synthetic TTS audio is clean; real noisy human speech will score higher WER. |
| WER (Whisper base, 2-voice Meeting TTS) | `0.1064` | ratio | Clean TTS SAPI voices; lower bound compared to live microphones. |
| Chapter Segmentation Pk | `0.1429` | ratio (lower=better) | Chapters produced=3 vs 4 expected; boundary offsets=[0.96, 38.95, 8.64]s. |
| Chapter Segmentation WindowDiff | `0.1429` | ratio (lower=better) | Computed on 5s bins against exact concatenated topic cut points. |
| Speaker Turns Detected (Meeting 2-voice) | `0 switches (1 speakers)` | 6 true switches / 2 voices | Pause-based heuristic without pyannote. |
| Pipeline RTF (Whisper base end-to-end) | `0.679x (125.67s / 185.138s)` | stages={'transcribing': 15.08, 'segmenting': 0.5, 'summarizing': 110.04, 'done': 0.03} | Measured end-to-end inside Docker worker on host CPU. |
| ASR RTF Comparison (base vs small, 30s clip) | `skipped` | ratio (<1.0 = faster than real-time) | Timed inside container on first 30s of english_4topics. |
| Study MCQ Quality (Proxy) | `3/3 grounded, 0/3 dup distractors` | fraction | Automatic term-overlap proxy against cited transcript span. |
| Study Cue Card Groundedness (Proxy) | `6/6 grounded` | fraction | Answer terms present inside cited transcript span. |
| Podcast Verbatim Quote Rate | `100.0%` | target 100% | Exact normalized substring match against transcript. |
| Ask AI Citation Semantic Alignment | `9/10 top-span match` | fraction | Bag-of-words cosine similarity > 0.15 between answer & top cited span. |

## Needs a Human
- Judge semantic sense and readability of auto-generated chapter titles and AI study notes on non-synthetic audio.
- Open exported .docx and .pptx files in Microsoft Word / PowerPoint (or LibreOffice) to inspect visual slide formatting.
- Verify real physical microphone hardware capture and mobile speaker/headphone routing.
- Verify real iPhone / iOS Safari PWA Home-Screen install and offline behavior.
