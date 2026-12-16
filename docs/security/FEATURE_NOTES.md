# EchoTag Security Feature Notes

Per project security-by-default rules, each capability and authentication change documents who can access it, accepted inputs, abuse cases, and enforced limits.

---

## Phase 0 — Scoped Stream Capability Tokens (`POST /api/v1/auth/stream-token`)

- **Purpose**: Eliminates transmitting the long-lived main login JWT in URL query strings (`?token=`) across media playback, SSE event streams, exports, chapter thumbnails, and Live WebSocket capture.
- **Note on Main Session JWT**: The 7-day main login JWT (`ACCESS_TOKEN_EXPIRE_MINUTES = 10080`) is retained temporarily during Phase 0 stabilization and **will be replaced in Phase 1** by short-lived access tokens kept in memory plus rotating refresh tokens stored in `httpOnly` cookies.
- **Who can access**:
  - `POST /api/v1/auth/stream-token`: Authenticated users (`Authorization: Bearer` JWT or `X-API-Key`).
  - `scope="media"` requires recording ownership (`user_id == job["user_id"]`); missing or non-owned jobs return **`404 Not Found`** (prevents job-ID enumeration).
  - `scope="ws_live"` requires user auth (and `write` scope if called with an `X-API-Key`).
  - SSE (`/api/v1/jobs/{job_id}/events`), Exports (`/api/v1/export/{job_id}/{format}`), and Thumbnails (`/api/v1/jobs/{job_id}/chapters/{cid}/thumbnail`) require `Authorization: Bearer` headers (via `fetch`), `X-API-Key`, or read-only `?share_token=` where applicable — URL `?token=` and `?stream_token=` are rejected with **`401`**.
- **What input it accepts**:
  - `StreamTokenRequest` (Pydantic v2 with `extra="forbid"`): `{ "scope": "media" | "ws_live", "job_id": str | None }` (`job_id` max 128 chars; required for `"media"`, forbidden for `"ws_live"`).
- **Token storage, lifetime, binding & single-use**:
  - Format: `st_<secrets.token_urlsafe(32)>` (192+ bits of cryptographic entropy).
  - Storage: Only `SHA-256(stream_token)` is stored in MongoDB `stream_tokens`, with a MongoDB TTL index (`expireAfterSeconds=0`) on `expires_at`.
  - `"ws_live"`: `STREAM_WS_TOKEN_TTL_SECONDS=60`, strictly **single-use** consumed atomically via MongoDB `find_one_and_update`.
  - `"media"`: `STREAM_MEDIA_TOKEN_TTL_SECONDS=300`, bound strictly to `(user_id, job_id, scope="media")`, multi-use during TTL solely to support HTML5 HTTP `206` byte-range seeks without exposing the main JWT; frontend `useStreamMediaSrc` proactively refreshes at 75% of TTL and re-mints + restores `currentTime` on media error.
- **Abuse cases & mitigations**:
  - *Main JWT leakage in proxy/access logs, `Referer` headers, or browser history*: Main JWTs passed via `?token=` are rejected (`401` / WS `4401`) on `/media`, `/audio`, `/events`, `/export`, `/thumbnail`, `/shared/{token}/audio`, `/ws/live`, and `/api/v1/ws/live`. Uvicorn logging filter (`QueryStringRedactionFilter`) and Nginx `redacted` log format scrub/omit query params, and responses include `Referrer-Policy: no-referrer` + `Cache-Control: no-store`.
  - *Cross-user minting / IDOR*: Mint endpoint returns `404` on non-owned `job_id`, and `validate_stream_token` enforces exact `job_id` + `scope` match.
  - *Token flooding*: Per-user rate limit (`STREAM_TOKEN_RATE_LIMIT_PER_MIN`, default `60/min`) returning `429` with `Retry-After`.
