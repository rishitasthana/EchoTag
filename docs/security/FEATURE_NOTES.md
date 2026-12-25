# EchoTag Security Feature Notes

Per project security-by-default rules, each capability and authentication change documents who can access it, accepted inputs, abuse cases, and enforced limits.

---

## Phase 0 — Scoped Stream Capability Tokens (`POST /api/v1/auth/stream-token`)

- **Purpose**: Eliminates transmitting the long-lived main login JWT in URL query strings (`?token=`) across media playback, SSE event streams, exports, chapter thumbnails, and Live WebSocket capture.
- **Note on Main Session JWT**: Updated in Phase 1 below (replaced 7-day `localStorage` JWT with 15-minute in-memory access JWT + rotating `httpOnly` refresh cookie).
- **Who can access**:
  - `POST /api/v1/auth/stream-token`: Authenticated users (`Authorization: Bearer` JWT or `X-API-Key`).
  - `scope="media"` requires recording ownership (`user_id == job["user_id"]`); missing or non-owned jobs return **`404 Not Found`**.
  - `scope="ws_live"` requires user auth (and `write` scope if called with an `X-API-Key`).
- **Storage, Lifetime & Controls**: `st_` prefix, >=192 bits entropy, stored SHA-256 hashed in MongoDB `stream_tokens` with TTL index; `ws_live` (`60s`) atomically single-use via `find_one_and_update`; `media` (`300s`) job-scoped for multi-range playback with frontend proactive/error refresh; URL `?token=` rejected `401`/`4401`; uvicorn + nginx query redaction and `Referrer-Policy: no-referrer`.

---

## Phase 1 — Authentication Hardening, Access Control, Headers, Uploads & Container Hardening

### 1. Short-Lived Access JWT, Rotating Refresh Cookies, CSRF, Lockout & Optional TOTP
- **Who can access**: Public `/api/v1/auth/{signup,login,demo,refresh}`; authenticated users on `/auth/{me,logout,logout-all,sessions,totp/*}`.
- **Accepted inputs**: Pydantic v2 `extra="forbid"` (`SignUpRequest`, `LoginRequest`, `TotpVerifyRequest`, `TotpDisableRequest`); min password length 12 + common-password blocklist.
- **Abuse cases & limits**:
  - Access JWTs expire in **15 minutes** (`ACCESS_TOKEN_EXPIRE_MINUTES=15`), carry `iss`, `aud`, `jti`, `exp`, algorithm pinned to `HS256`, and stay in frontend JS memory (never `localStorage`).
  - Refresh tokens (`etr_...`, 7-day TTL) live in `httpOnly`, `SameSite=Lax`, `Secure` (production) cookies scoped to `/api/v1/auth`, stored SHA-256 hashed in MongoDB `sessions` (`family_id`, `revoked_at`). Replay of an already-rotated refresh token revokes the entire session family (`401`).
  - Cookie state-changing endpoints enforce double-submit CSRF (`echotag_csrf` cookie matching `X-CSRF-Token` header).
  - Login lockout triggers after `LOGIN_LOCKOUT_THRESHOLD` (5) failures for `LOGIN_LOCKOUT_SECONDS` (300s) with generic errors (`"Invalid email or password."`).
  - Startup refuses to boot when `ENVIRONMENT=production` with default or `<32`-char `JWT_SECRET`.
  - Optional TOTP 2FA (`ENABLE_TOTP=False`) lazy-imports `pyotp`, encrypts TOTP seed at rest via `encrypt_secret`, and stores single-use SHA-256 recovery codes.

### 2. Default-Deny Router, Uniform `404` Ownership & Demo Account Isolation
- **Who can access**: Private API router enforces `dependencies=[Depends(require_current_user)]`. Public allowlist is explicit: `/health`, `/api/v1/evaluation`, `/api/v1/jobs` (returns `{"jobs": []}` when anonymous), `/api/v1/auth/*`, `/api/v1/shared/*`.
- **Controls**: Non-owned jobs, playlists, clips, webhooks, subscriptions, and exports return **`404 Not Found`** (blocking ID enumeration). Demo user (`is_demo=True`) has stricter rate limits and is rejected (`403`) from `/import-url`, `/webhooks*`, `/api-keys*`, `/integrations*`, and `/subscriptions*`.

### 3. Strict CSP, Security Headers & Self-Hosted Fonts
- **Controls**: `backend/app/main.py` and `frontend/nginx.conf` emit strict `Content-Security-Policy` (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `font-src 'self' data:`, zero `'unsafe-inline'`, zero third-party origins, `frame-ancestors 'none'`), `Permissions-Policy: microphone=(self), camera=(), geolocation=()`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `COOP: same-origin`, `CORP: same-site`, `HSTS` (production), and allowlist CORS. Fonts and Material Symbols `.woff2` assets are self-hosted in `frontend/public/fonts/`.

### 4. Upload Validation, Quotas, Archive Limits & FFmpeg Caps
- **Controls**: Magic-byte container verification before `ffprobe`; UUID-randomized server filenames (`original_<uuid>.<ext>`); per-user quota checks (`MAX_USER_STORAGE_MB`, `MAX_JOBS_PER_USER`); per-job isolated temp directories cleaned in `finally`; FFmpeg execution timeout (`FFMPEG_TIMEOUT_S`) & `-threads` cap; `validate_archive_safety` caps zip entry count and uncompressed bytes; optional ClamAV hook behind `ENABLE_CLAMAV=False`.

### 5. Production Container Hardening (`docker-compose.prod.yml`)
- **Controls**: Pinned base image digests (`node:20-alpine@sha256:...`, `nginx:1.27-alpine@sha256:...`, `python:3.11-slim@sha256:...`); non-root `echotag` / `nginx` runtime users; `read_only: true` root filesystem with scoped `tmpfs`; `cap_drop: [ALL]`, `no-new-privileges:true`, CPU/memory/`pids_limit`; separated `frontend`/`backend`/`data` Docker networks; MongoDB/Redis authentication enabled with zero host-published database ports.

---

## Phase 3 (`S5`) — Outbound LLM Prompt Isolation & Output Sanitization

- **Who can access**: Optional cloud LLM upgrades (`GEMINI_API_KEY` / `OPENAI_API_KEY`) invoked only by authenticated lens generation (`study`, `meeting`, `podcast`, summary variants) and grounded Q&A (`qa_engine.py`).
- **Controls & Limits**:
  - Untrusted transcripts, titles, questions, and excerpts are sanitized (`sanitize_untrusted_for_prompt` strips control characters and neutralizes `</untrusted_data>` tags) and wrapped in explicit `<untrusted_data label="...">...</untrusted_data>` blocks via `frame_untrusted_data`.
  - Gemini (`systemInstruction` + `tools: []`) and OpenAI (`role: "system"` + zero tools) enforce strict instruction/data separation.
  - All outbound LLM strings pass through `sanitize_llm_text` / `sanitize_llm_payload`, stripping markdown image exfiltration payloads (`![...](...)`), external/javascript/data links, unsafe HTML tags (`<script>`, `<iframe>`, `<img>`, `<svg>`), and raw URLs before Pydantic schema validation and response delivery.

---

## Phase 8 — Structured JSON Audit Logging & Supply-Chain Controls

- **Audit Trail (`backend/app/core/logging_config.py`)**: `audit_log()` emits single-line JSON records (`ts`, `level`, `event`, `outcome`, `user_id`, `ip`, redacted fields) to `echotag.audit` for signup, login success/failure, lockout, refresh rejection, logout-all, TOTP enable/disable, API key create/revoke, share create/revoke, magic-byte/quota upload rejections, and SSRF blocks. Sensitive field keys (`password`, `token`, `raw_key`, `secret`, etc.) are automatically masked.
- **Supply Chain**: `.github/dependabot.yml` covers `pip`, `npm`, `docker`, and `github-actions`; `.github/workflows/ci.yml` runs `scripts/security_scan.py` (`bandit`, `pip-audit`, `npm audit`).
