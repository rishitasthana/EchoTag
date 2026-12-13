"""
EchoTag — Scoped API Key CRUD & Verification (MongoDB).

Keys are stored solely as SHA-256 hashes; plaintext is returned once at creation.
"""
from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime

from app.core.config import settings
from app.core.database import get_database
from app.core.rate_limit import check_rate_limit
from app.core.security import hash_api_key
from app.models.user import get_user_by_id

API_KEYS_COL = "api_keys"
VALID_API_SCOPES = ("read", "write")


def _serialize_key(doc: dict) -> dict:
    return {
        "key_id": doc["key_id"],
        "user_id": doc["user_id"],
        "name": doc.get("name", "API Key"),
        "key_prefix": doc.get("key_prefix", "etk_..."),
        "scopes": list(doc.get("scopes") or ["read"]),
        "rate_limit_per_min": int(doc.get("rate_limit_per_min") or settings.API_KEY_RATE_LIMIT_PER_MIN),
        "created_at": doc.get("created_at"),
        "last_used_at": doc.get("last_used_at"),
        "revoked": bool(doc.get("revoked", False)),
        "revoked_at": doc.get("revoked_at"),
    }


async def create_api_key(
    user_id: str,
    name: str,
    scopes: list[str] | None = None,
    rate_limit_per_min: int | None = None,
) -> tuple[dict, str]:
    """Create a hashed API key for `user_id` and return `(public_record, raw_key_once)`."""
    db = get_database()
    clean_scopes = [s for s in (scopes or ["read", "write"]) if s in VALID_API_SCOPES]
    if not clean_scopes:
        clean_scopes = ["read"]
    # Preserve order without duplicates
    dedup_scopes = list(dict.fromkeys(clean_scopes))

    raw_key = f"etk_{secrets.token_urlsafe(24)}"
    limit = int(rate_limit_per_min or settings.API_KEY_RATE_LIMIT_PER_MIN)
    limit = max(1, min(600, limit))
    now = datetime.now(UTC)

    doc = {
        "key_id": str(uuid.uuid4()),
        "user_id": user_id,
        "name": (name or "API Key").strip()[:80] or "API Key",
        "key_prefix": raw_key[:10],
        "key_hash": hash_api_key(raw_key),
        "scopes": dedup_scopes,
        "rate_limit_per_min": limit,
        "created_at": now,
        "last_used_at": None,
        "revoked": False,
        "revoked_at": None,
    }
    await db[API_KEYS_COL].insert_one(dict(doc))
    return _serialize_key(doc), raw_key


async def list_api_keys(user_id: str) -> list[dict]:
    """Return all API keys belonging to `user_id` (hashes excluded)."""
    db = get_database()
    cursor = db[API_KEYS_COL].find({"user_id": user_id}, {"_id": 0, "key_hash": 0}).sort("created_at", -1)
    docs = await cursor.to_list(length=100)
    return [_serialize_key(d) for d in docs]


async def revoke_api_key(user_id: str, key_id: str) -> bool:
    """Revoke an owned API key. Returns False if not found or not owned."""
    db = get_database()
    res = await db[API_KEYS_COL].update_one(
        {"key_id": key_id, "user_id": user_id, "revoked": {"$ne": True}},
        {"$set": {"revoked": True, "revoked_at": datetime.now(UTC)}},
    )
    return res.matched_count > 0


async def authenticate_api_key(raw_key: str) -> dict | None:
    """
    Validate an `X-API-Key` header, enforce its per-key rate limit,
    and return the owning user dict annotated with `_api_key_scopes`.
    """
    raw = (raw_key or "").strip()
    if not raw or not raw.startswith("etk_"):
        return None
    db = get_database()
    key_hash = hash_api_key(raw)
    doc = await db[API_KEYS_COL].find_one(
        {"key_hash": key_hash, "revoked": {"$ne": True}},
        {"_id": 0},
    )
    if not doc:
        return None

    limit = int(doc.get("rate_limit_per_min") or settings.API_KEY_RATE_LIMIT_PER_MIN)
    check_rate_limit(f"api_key:{doc['key_id']}", limit, window_seconds=60)

    user = await get_user_by_id(doc["user_id"])
    if not user:
        return None

    await db[API_KEYS_COL].update_one(
        {"key_id": doc["key_id"]},
        {"$set": {"last_used_at": datetime.now(UTC)}},
    )
    enriched_user = dict(user)
    enriched_user["_api_key_id"] = doc["key_id"]
    enriched_user["_api_key_scopes"] = list(doc.get("scopes") or ["read"])
    return enriched_user
