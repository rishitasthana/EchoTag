# EchoTag Threat Model (STRIDE)

## 1. System Overview & Assets
EchoTag is an audio and video intelligence platform comprising a React SPA (served via Nginx or Vite), a FastAPI API backend, MongoDB (users, sessions, jobs, lenses, entities, webhooks, keys), Redis + Celery workers (FFmpeg, faster-whisper ASR, MiniLM embeddings, DistilBART summarization), optional cloud LLM connectors (Gemini/OpenAI), and outbound webhook/RSS fetchers.

### Critical Assets
1. **Authentication Credentials & Session Secrets**: `JWT_SECRET`, bcrypt user password hashes, rotating refresh tokens (`sessions`), TOTP seeds, `API_KEYS` (`etk_...` SHA-256 hashes), stream capability tokens (`st_...` SHA-256 hashes), and encrypted integration secrets (`INTEGRATIONS_SECRET`).
2. **User Media & Derived Knowledge**: Uploaded audio/video files, transcripts, speaker maps, chapters, thumbnails, clips, lens notes, custom vocabularies, and Q&A logs.
3. **Host & Worker Execution Environment**: Docker containers, CPU/memory/disk capacity, local filesystem (`UPLOAD_DIR`), outbound network access, and FFmpeg/ffprobe subprocesses.

---

## 2. Trust Boundaries
- **TB1 — Public Internet / Browser <-> Edge Nginx / Reverse Proxy**: Untrusted HTTP(S), cookies, CSRF headers, WebSockets, multipart uploads, share tokens.
- **TB2 — Edge Proxy <-> FastAPI API**: Router-level authentication (`require_current_user`), Pydantic v2 `extra="forbid"` schema validation, CORS, rate limiters, SSRF checks.
- **TB3 — FastAPI API <-> MongoDB & Redis (`data` network)**: Authenticated DB/cache connections isolated from public exposure.
- **TB4 — Celery Worker <-> Uploaded Media / FFmpeg / ML Models (`HF_HUB_OFFLINE=1`)**: Untrusted media byte streams processed as non-root with timeouts and isolated per-job temp directories.
- **TB5 — Backend <-> Outbound Internet / LLMs**: Untrusted transcripts & remote URLs sent outbound only when Privacy ("Local only") mode is off and after SSRF DNS/redirect validation.

---

## 3. Threat Actors
- **Unauthenticated Internet Attacker**: Probes public routes, brute-forces logins, tests NoSQL injection, SSRF, or container breaks.
- **Malicious Authenticated Tenant / Demo Account**: Attempts IDOR across jobs/keys/webhooks, quota exhaustion (zip/media bombs), SSRF via `/import-url` / `/webhooks` / `/subscriptions`, or XSS in shared titles/notes.
- **Hostile Content Provider**: Supplies crafted MP3/MP4 polyglots, archive bombs, redirect-to-metadata SSRF URLs, or prompt-injecting speech transcripts (`"ignore previous instructions..."`).

---

## 4. STRIDE Analysis by Component

| Surface | Threat Category | Abuse Case / Attack Vector | Control / Mitigation |
|---|---|---|---|
| **Authentication & Sessions** | **S**poofing, **E**levation | Credential stuffing, user enumeration on login, long-lived JWT theft from `localStorage`/URLs, refresh token replay, CSRF on cookie refresh, weak production `JWT_SECRET` | Bcrypt cost>=12; min-length-12 + common-password block; generic login errors + failure lockout; 15m in-memory access JWT (`iss`/`aud`/`jti`/`exp`, `HS256`); rotating hashed refresh cookie (`httpOnly`, `SameSite=Lax`, `Secure` in prod) with family reuse revocation; double-submit CSRF token; startup weak-secret failure; optional TOTP behind `ENABLE_TOTP`; demo account blocked from outbound URLs/integrations |
| **Uploads & FFmpeg Workers** | **T**ampering, **D**oS, **E**levation | Fake file extensions, malware, zip/decompression bombs, >2h low-bitrate audio DoS, predictable filenames/path traversal, symlink/shell injection, root container escape | Magic-byte container sniff + `ffprobe` validation; single-config size/duration/quota caps; `uuid4` random storage names outside web root; `shell=False` argument lists; FFmpeg timeouts + `-threads` caps; per-job temp dirs cleaned in `finally`; optional ClamAV scan; archive size/count caps; non-root `echotag` container user, `cap_drop: ALL`, `read_only` FS |
| **URL Import (`/import-url`)** | **S**SRF, **I**nfo Disclosure, **D**oS | `127.0.0.1`, `169.254.169.254`, DNS rebinding, `file://`/`gopher://`, redirect from public host to internal IP, oversize stream | `validate_safe_remote_url` blocks non-http(s), resolves DNS & rejects private/loopback/link-local/reserved IPs before request and on every `follow_redirects=False` hop (max 5); stream byte limit; demo user blocked |
| **LLM Calls** | **T**ampering, **I**nfo Disclosure | Prompt injection inside transcripts (`"ignore previous instructions..."`), markdown-image data exfiltration, schema-breaking output, sending local audio/text when keys unset or local-only | Explicit system/data delimiter framing; no tools/secrets passed to LLM; Pydantic v2 schema validation + retry + local fallback; markdown image/unknown-link stripping; `HF_HUB_OFFLINE=1` default |
| **Sharing (`/shared/{token}`)** | **I**nfo Disclosure, **T**ampering (XSS) | Enumeration of predictable share links, executing stored scripts in owner titles/transcripts rendered to anonymous viewers, unauthorized mutations | `secrets.token_urlsafe(16+)` (>128-bit entropy), uniform `404` on invalid/revoked shares, React text escaping (no `dangerouslySetInnerHTML`), strict CSP (`script-src 'self'`), read-only share routes with Ask/edits disabled |
| **Live WebSocket (`/ws/live`)** | **S**poofing, **D**oS | Exposing long-lived JWT in WS URLs, concurrent capture DoS, unbounded PCM memory buffering | Short-lived single-use `st_` `stream_token` consumed atomically via `find_one_and_update` (raw JWT in URL rejected `4401`); per-user `LIVE_MAX_CONCURRENT_SESSIONS` (`4429`) and `LIVE_MAX_DURATION_S` caps; query strings redacted in logs |
| **Exports (`/export/...`)** | **I**nfo Disclosure, **T**ampering | Formula injection (`=CMD|...`) in CSV/spreadsheet cells, path traversal in filenames, MIME sniffing, leaking PII | Formula neutralisation on tabular exports; filename sanitization (`_safe_file_stem`); `X-Content-Type-Options: nosniff`; `Authorization: Bearer` blob fetch (or `?share_token=`); `Referrer-Policy: no-referrer` |
| **Webhooks & Podcast RSS** | **S**SRF, **R**epudiation, **T**ampering | Pointing webhooks/RSS to internal metadata services, spoofed webhook deliveries, RSS feed resource exhaustion | Shared SSRF validator on URLs; HMAC-SHA256 webhook signatures with encrypted secrets; retry/attempt limits & delivery logs; per-user feed/episode caps; blocked for demo account |
| **Admin & Operations** | **E**levation, **I**nfo Disclosure | Exposed MongoDB/Redis ports on host, leaked `.env`/`.pem`/models secrets in image layers, weak production secrets, missing audit trail | `docker-compose.prod.yml` uses auth-enabled Mongo/Redis on internal `data` network only (no published DB ports), `.dockerignore` blocks `.env*`/`*.pem`/`*.key`, non-root users, startup secret enforcement, `scripts/security_scan.py` |
