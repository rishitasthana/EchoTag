"""
EchoTag — Refresh Session Model (MongoDB collection: `refresh_sessions`).

Supports rotating opaque refresh tokens (SHA-256 hashed at rest), token-family
reuse detection (revokes the entire family when a rotated token is replayed),
per-user session listing, single-session revocation, and Sign Out Everywhere.
"""
from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.config import settings
from app.core.database import get_database
from app.core.security import hash_api_key

COLLECTION = "refresh_sessions"


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


async def ensure_session_indexes() -> None:
    """Ensure unique indexes and MongoDB TTL expiry on `refresh_sessions`."""
    db = get_database()
    coll = db[COLLECTION]
    await coll.create_index("session_id", unique=True)
    await coll.create_index("token_hash", unique=True)
    await coll.create_index([("user_id", 1), ("revoked", 1)])
    await coll.create_index("family_id")
    await coll.create_index("expires_at", expireAfterSeconds=0)


async def create_refresh_session(
    user_id: str,
    *,
    family_id: str | None = None,
    user_agent: str = "",
    ip_address: str = "",
    ttl_days: int | None = None,
) -> tuple[str, dict[str, Any]]:
    """Create a fresh opaque refresh token session stored hashed in MongoDB."""
    db = get_database()
    now = datetime.now(UTC)
    days = int(ttl_days if ttl_days is not None else settings.REFRESH_TOKEN_EXPIRE_DAYS)
    expires_at = now + timedelta(days=max(1, days))

    raw_token = f"rt_{secrets.token_urlsafe(32)}"
    token_hash = hash_api_key(raw_token)
    session_id = str(uuid.uuid4())
    fam = family_id or str(uuid.uuid4())

    doc: dict[str, Any] = {
        "session_id": session_id,
        "family_id": fam,
        "user_id": user_id,
        "token_hash": token_hash,
        "created_at": now,
        "last_used_at": now,
        "expires_at": expires_at,
        "used": False,
        "used_at": None,
        "revoked": False,
        "revoked_at": None,
        "revoked_reason": None,
        "user_agent": (user_agent or "")[:200],
        "ip_address": (ip_address or "")[:64],
    }
    await db[COLLECTION].insert_one(doc)
    safe_doc = {k: v for k, v in doc.items() if k not in ("_id", "token_hash")}
    return raw_token, safe_doc


async def rotate_refresh_session(
    raw_token: str,
    *,
    user_agent: str = "",
    ip_address: str = "",
) -> tuple[str | None, dict[str, Any] | None, str | None]:
    """
    Validate and atomically rotate a refresh token.
    Returns `(new_raw_token, new_session_doc, error_reason)`.
    If an already-rotated/used token is replayed, revokes the ENTIRE token family.
    """
    if not raw_token or not isinstance(raw_token, str):
        return None, None, "missing"

    db = get_database()
    coll = db[COLLECTION]
    token_hash = hash_api_key(raw_token)
    now = datetime.now(UTC)

    existing = await coll.find_one({"token_hash": token_hash})
    if not existing:
        return None, None, "invalid"

    family_id = existing["family_id"]
    if existing.get("revoked"):
        return None, None, "revoked"

    if existing.get("used"):
        # Token replay detected: revoke the entire family immediately!
        await coll.update_many(
            {"family_id": family_id, "revoked": False},
            {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": "refresh_reuse"}},
        )
        return None, None, "reuse_detected"

    expires_at = _to_utc(existing.get("expires_at"))
    if expires_at is None or expires_at <= now:
        await coll.update_one(
            {"session_id": existing["session_id"]},
            {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": "expired"}},
        )
        return None, None, "expired"

    # Atomically consume this token so concurrent refresh requests cannot double-spend
    consumed = await coll.find_one_and_update(
        {"session_id": existing["session_id"], "used": False, "revoked": False},
        {"$set": {"used": True, "used_at": now, "last_used_at": now}},
    )
    if consumed is None:
        await coll.update_many(
            {"family_id": family_id, "revoked": False},
            {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": "refresh_reuse"}},
        )
        return None, None, "reuse_detected"

    new_raw, new_doc = await create_refresh_session(
        existing["user_id"],
        family_id=family_id,
        user_agent=user_agent or existing.get("user_agent", ""),
        ip_address=ip_address or existing.get("ip_address", ""),
    )
    return new_raw, new_doc, None


async def list_active_sessions(user_id: str) -> list[dict[str, Any]]:
    """Return active (non-revoked, unused, non-expired) refresh sessions for a user."""
    db = get_database()
    now = datetime.now(UTC)
    cursor = db[COLLECTION].find(
        {
            "user_id": user_id,
            "revoked": False,
            "used": False,
            "expires_at": {"$gt": now},
        },
        {"_id": 0, "token_hash": 0},
    ).sort("last_used_at", -1)
    rows = await cursor.to_list(length=100)
    out: list[dict[str, Any]] = []
    for row in rows:
        item = dict(row)
        for key in ("created_at", "last_used_at", "expires_at"):
            val = _to_utc(item.get(key))
            item[key] = val.isoformat() if val else ""
        out.append(item)
    return out


async def revoke_session_by_id(user_id: str, session_id: str) -> bool:
    """Revoke an active session family owned by `user_id`."""
    db = get_database()
    coll = db[COLLECTION]
    now = datetime.now(UTC)
    target = await coll.find_one({"session_id": session_id, "user_id": user_id})
    if not target:
        return False
    await coll.update_many(
        {"family_id": target["family_id"], "user_id": user_id, "revoked": False},
        {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": "user_revoked"}},
    )
    return True


async def revoke_session_by_raw_token(raw_token: str | None) -> bool:
    """Revoke the token family corresponding to a refresh cookie on explicit logout."""
    if not raw_token:
        return False
    db = get_database()
    coll = db[COLLECTION]
    token_hash = hash_api_key(raw_token)
    target = await coll.find_one({"token_hash": token_hash})
    if not target:
        return False
    now = datetime.now(UTC)
    await coll.update_many(
        {"family_id": target["family_id"], "revoked": False},
        {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": "logout"}},
    )
    return True


async def revoke_all_user_sessions(user_id: str, *, reason: str = "logout_all") -> int:
    """Revoke every active refresh session belonging to `user_id`."""
    db = get_database()
    now = datetime.now(UTC)
    res = await db[COLLECTION].update_many(
        {"user_id": user_id, "revoked": False},
        {"$set": {"revoked": True, "revoked_at": now, "revoked_reason": reason}},
    )
    return int(res.modified_count)
