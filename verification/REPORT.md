# EchoTag QA & Security Verification Report (20261216T191231Z)

- **Mode**: `quick`
- **Started**: `2026-12-16T19:12:31.492389+00:00` | **Elapsed**: `707.36s`
- **Overall Verdict**: **READY WITH KNOWN ISSUES**
- **Counts**: `36 PASS` | `3 FAIL` (`P0=0`, `P1=0`, `P2=3`) | `3 SKIP` | `0 BLOCKED`

## Executive Summary & Top Defects

### 1. [P2] `SEC-DEPENDENCY-AUDIT` — pip-audit (backend requirements) and npm audit (frontend)
- **Detail**: pip_vulns=95 (ok), npm_high_critical=5
- **Evidence**: `verification/artifacts/20261216T191231Z/pip_audit.json`

### 2. [P2] `UI-NO-EMOJIS-SRC` — Scan frontend/src for forbidden emojis or stale Maya/Alex placeholders
- **Detail**: emoji_files=[], placeholder_hits=['frontend\\src\\components\\TranscriptPanel.jsx:maya', 'frontend\\src\\pages\\AuthPage.jsx:maya']

### 3. [P2] `UI-AXE-ACCESSIBILITY` — Axe-core WCAG audit (serious & critical violations) on Home, Upload & Explore
- **Detail**: Serious/Critical violations=8: [{'page': '/', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nodes': 1}, {'page': '/upload', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/upload', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nodes': 1}]
- **Evidence**: `verification/artifacts/20261216T191231Z/axe_violations.json`

## All Verification Checks

| ID | Area | Check | Status | Severity | Evidence | Detail |
|---|---|---|---|---|---|---|
| `FIXTURES-GEN` | Fixtures | Generate deterministic speech, multi-topic MP4 video, meeting, podcast & edge fixtures | **PASS** | `P1` | `verification/artifacts/20261216T191231Z/fixtures_manifest.json` | tts=pyttsx3, eng_dur=185.138s, hi=OK, ta=OK |
| `STACK-BOOT` | Environment | Isolated echotag_verify stack cold-start & health readiness | **PASS** | `P0` | - | Ready=True in 0.62s (ports 18000/13000/27027/6390) |
| `ENV-CONTAINERS` | Environment | Verify stack containers running with zero restarts/tracebacks | **PASS** | `P1` | `verification/artifacts/20261216T191231Z/docker_startup_logs.txt` | Containers=5, unhealthy=[], tracebacks=False, states={'echotag_verify-backend-1': 'running', 'echotag_verify-frontend-1': 'running', 'echotag_verify-mongodb-1': 'running', 'echotag |
| `ENV-IMAGES` | Environment | Record built Docker image sizes | **PASS** | `INFO` | `verification/artifacts/20261216T191231Z/docker_images.txt` | Recorded image inventory (17 lines) |
| `ENV-HEALTH-OPENAPI` | Environment | /health, /docs, /openapi.json & frontend container HTTP 200 | **PASS** | `P0` | `verification/artifacts/20261216T191231Z/openapi_routes.json` | /health=200, /docs=200, /openapi.json=200 (78 ops), frontend=200 |
| `ENV-PROBE-ROOT-CAUSE` | Environment | Verify startup probe wait behavior & explain earlier WinError 10061 | **PASS** | `INFO` | - | Root cause of earlier probe exit code 1 (httpx.ConnectError WinError 10061): uvicorn cold-imports app.main + Mongo/pipeline modules in ~10-15s on CPU, while the immediate probe sle |
| `API-DEMO-COLD-LATENCY` | Functional API | Cold /auth/demo latency <= 15s (non-blocking UX check) | **PASS** | `P1` | - | POST /auth/demo took 2.14s on cold container (blocks async event loop while downloading HuggingFace embeddings). |
| `API-AUTH` | Functional API | Auth flows (signup/weak/dup/login/wrong/me/expired/demo seeded media) | **PASS** | `INFO` | - | weak=422, signup=201, dup=409, bad_pw=401, exp=401, demo_seeded=True |
| `API-DURATION-CAP` | Functional API | Reject 7300s (>2h) low-bitrate audio with explicit duration message | **PASS** | `P1` | - | upload=202 -> job=failed err='Audio duration (7300s) exceeds the 7200s (2h) limit.' |
| `API-BAD-FILES` | Functional API | Reject fake .mp3 (415), truncated mp3 (415), >20MB upload (413 citing limit) | **PASS** | `P1` | - | fake=415, corrupt=415, over_limit=413 ('File exceeds maximum allowed size limit of 20MB (uploaded > 21MB).'), trav=202, spec=202 |
| `API-INGEST-CORE` | Functional API | Ingest 3 core TTS recordings via real Whisper/MiniLM/DistilBART pipeline + SSE | **PASS** | `INFO` | `verification/artifacts/20261216T191231Z/sse_stage_timings.json` | eng=done(38.27s, err=), mtg=done(10.08s), pod=done(11.08s) |
| `API-DEDUPE` | Functional API | Duplicate byte-identical upload returns existing job_id without re-queuing | **PASS** | `P1` | - | status=202, msg='duplicate detected: matching recording 'podcast_quotes.wav' ', returned=5541e6fc-8f25-4780-a1cf-cd4822e53df0 expected=5541e6fc-8f25-4780-a1cf-cd4822e53df0 |
| `API-VIDEO-EDGE-AUDIO` | Functional API | Process multi-topic MP4 video + 5s silence + 30s white noise cleanly | **PASS** | `P1` | - | video=done(76.43s), silence=done, noise=done |
| `API-BATCH-3` | Functional API | Concurrent 3-file batch upload returns distinct jobs and completes | **PASS** | `P1` | - | uploaded=3/3, states=['done', 'done', 'done'] |
| `API-IMPORT-URL-PUBLIC` | Functional API | Remote /import-url download from public Wikimedia CC0 OGG | **SKIP** | `INFO` | - | Remote CDN rejected fetch (400: {"detail":"Failed to fetch audio from URL (HTTP 403)."}) |
| `API-RESULTS-INTEGRITY` | Functional API | Transcript monotonicity, non-overlapping chapters, density, sentiment & valid thumbnails | **PASS** | `P1` | - | lang=en, mono=True, ch_ok=True (n=3), aud_thumb=True, vid_thumb=True |
| `API-TRANSLATE-HINDI` | Functional API | Hindi clip task=transcribe vs task=translate output comparison | **PASS** | `P1` | - | transcribe_len=91 (Namaste! Today we are discussing with Rit Pranali Network, V), translate_len=98 (Namaste! Today we are discussing the network, development of) |
| `API-LENSES-ALL` | Functional API | Validate Overview/Study/Meeting/Podcast outputs, offline local gen, partial regen & staleness | **PASS** | `P1` | - | mcq=True(3), cards=True, local=True, mtg_planted=True, pod_verbatim=True(3), ch_fmt=True, partial=200, stale=True |
| `API-EDIT-PERSISTENCE` | Functional API | Title, speaker rename, transcript edit, chapter merge/split, action item & progress persist | **PASS** | `P1` | - | title='Verified 4-Topic Lecture', spk='Dr. Lecturer', pos=42.5, act_done=True |
| `API-ASK-SEARCH` | Functional API | Ask AI grounded citations (10), unanswerable refusal (3) & paraphrased search (3) | **PASS** | `P1` | - | cit_hits=10/10, sim_ok=10/10, unanswerable_refused=3/3, paraphrased_search=3/3 |
| `API-KNOWLEDGE-EXPORTS` | Functional API | Entities, related chapters, vocab, summaries, clips (<=10m), playlists, compare, exports & PII | **PASS** | `P1` | - | vocab=True, clips=(200/200/cap=422), exp={'srt': True, 'vtt': True, 'json': True, 'docx': True, 'pptx': True, 'meeting_md': True, 'meeting_docx': True, 'podcast_ch': True}, pii_mas |
| `API-SHARE-REVOKE` | Functional API | Share link lifecycle & DELETE /jobs/{id}/share revocation endpoint | **PASS** | `P1` | - | share_public=200, DELETE /share=200 (no revoke endpoint returns 404/405) |
| `API-EXPORT-PDF-LIBREOFFICE` | Functional API | Convert DOCX/PPTX exports to PDF with LibreOffice headless | **SKIP** | `INFO` | - | LibreOffice (soffice) is not installed on this Windows host. |
| `API-PLATFORM-KEYS` | Functional API | Scoped X-API-Key create, read/write enforcement, and revocation | **PASS** | `INFO` | - | create=201, read=200, write_blocked=403, after_revoke=401 |
| `API-RSS-LOCAL-SSRF-AND-ALLOWLIST` | Functional API | Local RSS / Webhook HTTP receiver test across Docker SSRF boundary | **SKIP** | `INFO` | - | EchoTag enforces strict SSRF blocking on localhost/private/Docker host IPs with no unsafe test allowlist bypass in product code (verified blocked in SEC-SSRF). |
| `API-WS-LIVE` | Functional API | WebSocket /ws/live auth, concurrency cap, real PCM captions, Nginx proxy & job completion | **PASS** | `P1` | - | {'no_tok': 'rejected:InvalidStatus', 'bad_tok': 'rejected:InvalidStatus', 'exp_tok': 'rejected:InvalidStatus', 'main_jwt_in_url': 'rejected:InvalidStatus', 'ready': True, 'concurre |
| `QUAL-EVAL-BENCHMARK` | Quality | Run repo evaluation benchmark inside verify backend & verify /api/v1/evaluation | **PASS** | `P1` | - | exec_rc=0, endpoint=200 available=True |
| `SEC-ISOLATION-OPENAPI` | Security | Cross-user B, unauth, and garbage-token isolation across API & export routes | **PASS** | `P0` | `verification/artifacts/20261216T191231Z/security_isolation_matrix.json` | Leaks detected=0: [] |
| `SEC-PUBLIC-ALLOWLIST` | Security | Enumerate all unauthenticated GET routes returning 200 | **PASS** | `P0` | `verification/artifacts/20261216T191231Z/public_routes_allowlist.json` | Public 200 GET routes (3): ['GET /api/v1/evaluation', 'GET /api/v1/jobs', 'GET /health'] |
| `SEC-SSRF` | Security | SSRF block sweep across /import-url, /webhooks, /subscriptions (15 vectors) | **PASS** | `P0` | - | Bypasses=0: [] |
| `SEC-INJECTION-AUTH-CORS` | Security | NoSQL injection, deep JSON, CORS origins, JWT alg=none/tampering & 429 rate limits | **PASS** | `INFO` | - | nosql=422, cors_leak=False, alg_none=401, 429_hit=True, retry_after=True |
| `SEC-HEADERS-AND-RETRY-AFTER` | Security | HTTP security headers (X-Content-Type-Options/X-Frame-Options/CSP) & 429 Retry-After | **PASS** | `P2` | - | security_headers=['x-content-type-options', 'x-frame-options', 'content-security-policy'], 429_retry_after_header=True |
| `SEC-AT-REST-HASHING` | Security | Inspect echotag_verify_db for bcrypt passwords & SHA-256 hashed API keys | **PASS** | `P0` | - | bcrypt_prefix_ok=True, api_keys_sha256_count=2 ok=True |
| `SEC-SECRET-HYGIENE` | Security | Check .env git-ignored and scan git history + Docker layers for credentials | **PASS** | `P0` | - | env_ignored=True, leaks=[] |
| `SEC-DELETE-CLEANUP` | Security | Deleting a recording removes Mongo row, media files, keyframes, and thumbnails | **PASS** | `P1` | - | delete=200, dir_removed=True, get_after=404 |
| `SEC-DEPENDENCY-AUDIT` | Security | pip-audit (backend requirements) and npm audit (frontend) | **FAIL** | `P2` | `verification/artifacts/20261216T191231Z/pip_audit.json` | pip_vulns=95 (ok), npm_high_critical=5 |
| `UI-NO-EMOJIS-SRC` | Frontend UI | Scan frontend/src for forbidden emojis or stale Maya/Alex placeholders | **FAIL** | `P2` | - | emoji_files=[], placeholder_hits=['frontend\\src\\components\\TranscriptPanel.jsx:maya', 'frontend\\src\\pages\\AuthPage.jsx:maya'] |
| `UI-DEMO-BTN-VISIBLE` | Frontend UI | Header 'Try demo account' button is visible on desktop viewport | **PASS** | `P1` | - | count=1, is_visible=True (AppLayout uses Tailwind 'hidden xs:flex' without 'xs' breakpoint in tailwind.config.js) |
| `UI-BROWSER-CHROMIUM` | Frontend UI | Render all main routes in chromium without layout overflow/crash | **PASS** | `P1` | `verification/artifacts/20261216T191231Z/screenshots` | overflow_pages=[], errors=[] |
| `UI-E2E-XSS-PWA-LIVE` | Frontend UI | Interactive E2E flows, XSS escaping, Live tab, PWA offline cache safety & logout cleanup | **PASS** | `P1` | `verification/artifacts/20261216T191231Z/screenshots` | flow={'player_job_source': 'eng', 'lenses_clicked': True, 'xss_triggered': False, 'explore_ran': True, 'shared_incognito_ok': True, 'live_tab_exercised': True, 'offline_banner': Tr |
| `UI-AXE-ACCESSIBILITY` | Accessibility | Axe-core WCAG audit (serious & critical violations) on Home, Upload & Explore | **FAIL** | `P2` | `verification/artifacts/20261216T191231Z/axe_violations.json` | Serious/Critical violations=8: [{'page': '/', 'id': 'color-contrast', 'impact': 'serious', 'nodes': 1}, {'page': '/', 'id': 'label-content-name-mismatch', 'impact': 'serious', 'nod |
| `UI-LIGHTHOUSE` | Frontend UI | Lighthouse Performance, Accessibility & PWA audits saved to HTML/JSON | **PASS** | `INFO` | `verification/artifacts/20261216T191231Z/lighthouse` | Scores={'home': {'performance': 91, 'accessibility': 95}, 'upload': {'performance': 95, 'accessibility': 80}, 'player': {'performance': 38, 'accessibility': 100}} |

## Claims vs Reality

| Phase 10 Summary Claim | Measured Reality | Status |
|---|---|---|
| Phase 10 summary: pytest tests/ -v = 87 passed | Skipped host pytest re-run in --quick mode (run --full or --only env to verify) | **SKIP** |
| Earlier verification step exited 1 on live probe, then succeeded | Root cause of earlier probe exit code 1 (httpx.ConnectError WinError 10061): uvicorn cold-imports app.main + Mongo/pipeline modules in ~10-15s on CPU, while the immediate probe slept only 2s before issuing GET /health; once uvicorn completed startup (confirmed in subsequent probe), /health returned 200. | **EXPLAINED** |

## Quality Measurements

| Metric | Measured Value | Unit / Target | Caveats |
|---|---|---|---|
| WER (Whisper base, English 4-topic TTS) | `0.0734` | ratio (0=perfect) | Synthetic TTS audio is clean; real noisy human speech will score higher WER. |
| WER (Whisper base, 2-voice Meeting TTS) | `0.1064` | ratio | Clean TTS SAPI voices; lower bound compared to live microphones. |
| Chapter Segmentation Pk | `0.1429` | ratio (lower=better) | Chapters produced=3 vs 4 expected; boundary offsets=[0.96, 38.95, 8.64]s. |
| Chapter Segmentation WindowDiff | `0.1429` | ratio (lower=better) | Computed on 5s bins against exact concatenated topic cut points. |
| Speaker Turns Detected (Meeting 2-voice) | `0 switches (1 speakers)` | 6 true switches / 2 voices | Pause-based heuristic without pyannote. |
| Pipeline RTF (Whisper base end-to-end) | `0.207x (38.27s / 185.138s)` | stages={'transcribing': 16.6, 'summarizing': 21.59, 'done': 0.06} | Measured end-to-end inside Docker worker on host CPU. |
| ASR RTF Comparison (base vs small, 30s clip) | `skipped` | ratio (<1.0 = faster than real-time) | Timed inside container on first 30s of english_4topics. |
| Study MCQ Quality (Proxy) | `3/3 grounded, 0/3 dup distractors` | fraction | Automatic term-overlap proxy against cited transcript span. |
| Study Cue Card Groundedness (Proxy) | `6/6 grounded` | fraction | Answer terms present inside cited transcript span. |
| Podcast Verbatim Quote Rate | `100.0%` | target 100% | Exact normalized substring match against transcript. |
| Ask AI Citation Semantic Alignment | `10/10 top-span match` | fraction | Bag-of-words cosine similarity > 0.15 between answer & top cited span. |

## Needs a Human
- Judge semantic sense and readability of auto-generated chapter titles and AI study notes on non-synthetic audio.
- Open exported .docx and .pptx files in Microsoft Word / PowerPoint (or LibreOffice) to inspect visual slide formatting.
- Verify real physical microphone hardware capture and mobile speaker/headphone routing.
- Verify real iPhone / iOS Safari PWA Home-Screen install and offline behavior.
