"""
EchoTag — Scoped, Short-Lived Stream Capability Tokens.

Replaces passing the long-lived main login JWT in URLs for `<audio>`/`<video>`
playback and Live WebSocket connections. Tokens are random (`st_...`, 192+ bits),
stored SHA-256 hashed in MongoDB `stream_tokens` with a TTL index, bound to
`(user_id, job_id, scope)`, and atomically single-use for `ws_live`.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from app.core.config import settings
from app.core.database import get_database
from pymongo import ReturnDocument

COLLECTION = "stream_tokens"
STREAM_TOKEN_PREFIX = "st_"
StreamScope = Literal["media", "ws_live"]

_indexed_dbs: set[int] = set()


def hash_stream_token(raw_token: str) -> str:
    """Return SHA-256 hex digest of a raw stream token."""
    return hashlib.sha256((raw_token or "").encode("utf-8")).hexdigest()


async def ensure_stream_token_indexes() -> None:
    """Ensure unique hash index and MongoDB TTL index on `expires_at`."""
    db = get_database()
    db_id = id(db)
    if db_id in _indexed_dbs:
        return
    coll = db[COLLECTION]
    await coll.create_index("token_hash", unique=True, name="idx_stream_token_hash_unique")
    await coll.create_index("expires_at", expireAfterSeconds=0, name="idx_stream_token_expires_ttl")
    _indexed_dbs.add(db_id)


async def create_stream_token(
    *,
    user_id: str,
    scope: StreamScope,
    job_id: str | None = None,
    ttl_seconds: int | None = None,
) -> tuple[str, dict[str, Any]]:
    """Create and persist a short-lived hashed stream token."""
    await ensure_stream_token_indexes()
    if ttl_seconds is None:
        ttl_seconds = (
            int(settings.STREAM_WS_TOKEN_TTL_SECONDS)
            if scope == "ws_live"
            else int(settings.STREAM_MEDIA_TOKEN_TTL_SECONDS)
        )
    ttl_seconds = max(1, int(ttl_seconds))
    single_use = scope == "ws_live"

    raw_token = f"{STREAM_TOKEN_PREFIX}{secrets.token_urlsafe(32)}"
    now = datetime.now(UTC)
    expires_at = now + timedelta(seconds=ttl_seconds)

    doc: dict[str, Any] = {
        "token_hash": hash_stream_token(raw_token),
        "user_id": user_id,
        "scope": scope,
        "job_id": job_id,
        "single_use": single_use,
        "created_at": now,
        "expires_at": expires_at,
        "consumed_at": None,
        "last_used_at": None,
    }
    db = get_database()
    await db[COLLECTION].insert_one(doc)
    doc.pop("_id", None)
    return raw_token, doc


async def validate_stream_token(
    raw_token: str,
    *,
    expected_scope: StreamScope,
    job_id: str | None = None,
) -> dict[str, Any] | None:
    """
    Validate and (when `single_use=True`) atomically consume a stream token
    using MongoDB `find_one_and_update`.
    """
    if not raw_token or not raw_token.startswith(STREAM_TOKEN_PREFIX):
        return None

    await ensure_stream_token_indexes()
    token_hash = hash_stream_token(raw_token)
    now = datetime.now(UTC)

    query: dict[str, Any] = {
        "token_hash": token_hash,
        "scope": expected_scope,
        "expires_at": {"$gt": now},
        "$or": [{"single_use": False}, {"consumed_at": None}],
    }
    if expected_scope == "media":
        if not job_id:
            return None
        query["job_id"] = job_id

    db = get_database()
    return await db[COLLECTION].find_one_and_update(
        query,
        {"$set": {"consumed_at": now, "last_used_at": now}},
        projection={"_id": 0},
        return_document=ReturnDocument.AFTER,
    )
