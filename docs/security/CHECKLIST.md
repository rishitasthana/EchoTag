# EchoTag OWASP Security Compliance Checklist

Tracks compliance against **OWASP API Security Top 10 (2023)** and **OWASP ASVS Level 2 (Selected Core Controls)**.

---

## A. OWASP API Security Top 10 (2023)

| ID | Category | Status | Control & Code / Test Link |
|---|---|---|---|
| **API1:2023** | Broken Object Level Authorization (BOLA) | **Done** | Uniform `get_owned_resource_or_404` (`404` on non-owned jobs, clips, playlists, webhooks, subscriptions, keys, exports) in `backend/app/api/v1/auth.py` & `routes.py`; tested in `test_security_isolation_regression.py` and `test_phase1_security_foundation.py`. |
| **API2:2023** | Broken Authentication | **Done** | Min-12 + common-password checks, generic login errors, progressive lockout, bcrypt cost=12, 15m JWT (`iss`/`aud`/`jti`/`exp`, `HS256`), rotating `httpOnly` refresh tokens with reuse revocation, CSRF double-submit, `st_` single-use WS/media stream tokens, optional TOTP (`ENABLE_TOTP`). Tested in `test_phase0_stream_tokens.py`, `test_phase1_security_foundation.py`. |
| **API3:2023** | Broken Object Property Level Authorization | **Done** | Explicit Pydantic v2 schemas with `extra="forbid"` on auth, stream tokens, inputs; response projections strip `password_hash`, `key_hash`, embeddings, and raw integration secrets (`mask_secret`). |
| **API4:2023** | Unrestricted Resource Consumption | **Done** | Per-user/IP rate limits with `Retry-After` on login, demo, signup, refresh, ask, lens generation, and stream-token minting; upload size, duration (2h), clip duration (10m), per-user storage/jobs quota, FFmpeg CPU/timeout caps, zip/archive limits. |
| **API5:2023** | Broken Function Level Authorization | **Done** | Router-level `dependencies=[Depends(require_current_user)]` default-deny on private router; explicit public allowlist tested; `require_non_demo_user` blocks demo account from webhooks, API keys, integrations, RSS, and `/import-url`; API key `read`/`write` scopes enforced. |
| **API6:2023** | Unrestricted Access to Sensitive Business Flows | **Done** | `/auth/demo` isolated/rate-limited/auto-seeded; duplicate upload deduplication per `user_id`; batch/concurrent limits on Live WebSocket (`LIVE_MAX_CONCURRENT_SESSIONS`). |
| **API7:2023** | Server Side Request Forgery (SSRF) | **Done** | `validate_safe_remote_url` blocks non-http(s), localhost, private/loopback/link-local/reserved IPs, and DNS-rebinding/redirects on `/import-url`, `/webhooks`, `/subscriptions`. Verified by 15+ vectors in `verification/checks_security.py` (`SEC-SSRF`). |
| **API8:2023** | Security Misconfiguration | **Done** | Strict CSP (`default-src 'self'`, zero `'unsafe-inline'`, zero third-party CDNs), `Permissions-Policy`, `HSTS` (prod), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `COOP`/`CORP`, CORS allowlist, production weak-`JWT_SECRET` startup refusal, non-root `docker-compose.prod.yml`. |
| **API9:2023** | Improper Inventory Management | **Done** | Versioned `/api/v1` router, OpenAPI schema audited against isolation tests (`SEC-ISOLATION-OPENAPI`), documented public allowlist (`SEC-PUBLIC-ALLOWLIST`). |
| **API10:2023** | Unsafe Consumption of APIs | **Done** | SSRF checks + size/redirect caps on remote URLs and RSS feeds (`max_redirects=5`); outbound LLM system/data delimiter framing (`<untrusted_data>`), `tools=[]`, Pydantic validation, and markdown-image/URL/HTML output sanitization (`lens_common.py`, `qa_engine.py`, `summary_variants.py`). |

---

## B. OWASP ASVS Level 2 (Core Verification Controls)

| Area | Control | Status | Reference / Notes |
|---|---|---|---|
| **V1 Architecture** | Threat model & feature security notes | **Done** | `docs/security/THREAT_MODEL.md`, `docs/security/FEATURE_NOTES.md` |
| **V2 Authentication** | Min 12 chars, common-password rejection, bcrypt>=12, lockout, generic errors, optional MFA | **Done** | `backend/app/core/security.py`, `backend/app/api/v1/auth.py` |
| **V3 Session Management** | Short-lived access JWT (`15m`), `httpOnly`/`SameSite`/`Secure` refresh cookie rotation + reuse revocation, "sign out everywhere", CSRF check, no long-lived JWT in URLs/localStorage | **Done** | `backend/app/models/session.py`, `backend/app/models/stream_token.py`, `frontend/src/api/client.ts` |
| **V4 Access Control** | Default-deny router dependency, uniform `404` on non-owned objects | **Done** | `backend/app/api/v1/routes.py`, `backend/app/api/v1/auth.py`, `test_phase1_security_foundation.py` |
| **V5 Validation & Sanitization** | Pydantic v2 `extra="forbid"`, strict types rejecting NoSQL dict operators, magic bytes + `ffprobe`, zip limits | **Done** | `backend/app/api/v1/schemas.py`, `backend/app/core/storage.py` |
| **V6 Cryptography** | `secrets` >=128 bits, SHA-256 hashed API/refresh/stream tokens, constant-time `hmac.compare_digest` | **Done** | `backend/app/core/security.py`, `backend/app/models/*.py` |
| **V7 Logging & Errors** | Query-string token redaction in uvicorn & nginx logs, generic 503/500 responses with no stack traces, structured JSON audit logging | **Done** | `backend/app/core/logging_config.py` (`audit_log`), `frontend/nginx.conf` |
| **V12 Files & Resources** | UUID filenames outside webroot, `nosniff`, per-job isolated temp dirs, non-root containers | **Done** | `backend/app/core/storage.py`, `Dockerfile`, `docker-compose.prod.yml` |
| **V13/V14 Config & Deps** | Production startup secret check, strict CSP with self-hosted fonts, automated `scripts/security_scan.py` | **Done** | `backend/app/main.py`, `frontend/public/fonts/`, `scripts/security_scan.py` |
