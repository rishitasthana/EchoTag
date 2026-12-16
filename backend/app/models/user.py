"""
EchoTag — User model and MongoDB CRUD helpers.
Collection: users
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.database import get_database

COLLECTION = "users"

SAFE_USER_PROJECTION = {
    "_id": 0,
    "password_hash": 0,
    "totp_secret_encrypted": 0,
    "totp_pending_secret_encrypted": 0,
    "recovery_codes_hashes": 0,
}


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


async def create_user(
    email: str,
    password_hash: str,
    name: str,
    tier: str = "Pro",
    is_demo: bool = False,
) -> dict[str, Any]:
    """Create a new user document in MongoDB."""
    db = get_database()
    user_id = str(uuid.uuid4())
    doc: dict[str, Any] = {
        "user_id": user_id,
        "email": email.strip().lower(),
        "password_hash": password_hash,
        "name": name.strip(),
        "tier": tier,
        "is_demo": bool(is_demo),
        "totp_enabled": False,
        "failed_login_attempts": 0,
        "locked_until": None,
        "created_at": datetime.now(UTC),
        "avatar_url": None,
    }
    await db[COLLECTION].insert_one(doc)
    doc.pop("_id", None)
    doc.pop("password_hash", None)
    return doc


async def get_user_by_email(email: str) -> dict[str, Any] | None:
    """Fetch full user document by email (case-insensitive) for authentication."""
    db = get_database()
    return await db[COLLECTION].find_one(
        {"email": email.strip().lower()},
        {"_id": 0},
    )


async def get_user_by_id(user_id: str) -> dict[str, Any] | None:
    """Fetch public user document by user_id without sensitive auth fields."""
    db = get_database()
    return await db[COLLECTION].find_one(
        {"user_id": user_id},
        SAFE_USER_PROJECTION,
    )


async def update_user_profile(user_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    """Update profile fields for a user."""
    db = get_database()
    allowed = {"name", "tier", "avatar_url", "is_demo"}
    safe_updates = {k: v for k, v in updates.items() if k in allowed}
    if not safe_updates:
        return await get_user_by_id(user_id)

    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {"$set": safe_updates},
    )
    return await get_user_by_id(user_id)


def is_user_locked_out(user: dict[str, Any] | None) -> tuple[bool, int]:
    """Return `(True, retry_after_seconds)` if user is currently locked out."""
    if not user:
        return False, 0
    locked_until = _to_utc(user.get("locked_until"))
    if locked_until is None:
        return False, 0
    now = datetime.now(UTC)
    if locked_until > now:
        remaining = max(1, int((locked_until - now).total_seconds()))
        return True, remaining
    return False, 0


async def record_failed_login(email: str, *, threshold: int, lockout_seconds: int) -> tuple[bool, int]:
    """Increment failed login attempts and set progressive `locked_until` when threshold is reached."""
    db = get_database()
    norm_email = email.strip().lower()
    user = await db[COLLECTION].find_one({"email": norm_email}, {"_id": 0, "user_id": 1, "failed_login_attempts": 1})
    if not user:
        return False, 0
    attempts = int(user.get("failed_login_attempts") or 0) + 1
    updates: dict[str, Any] = {"failed_login_attempts": attempts, "last_failed_login_at": datetime.now(UTC)}
    locked = False
    retry_after = 0
    if attempts >= max(1, threshold):
        multiplier = min(8, 2 ** max(0, attempts - threshold))
        lock_for = int(lockout_seconds) * multiplier
        updates["locked_until"] = datetime.now(UTC) + timedelta(seconds=lock_for)
        locked = True
        retry_after = lock_for
    await db[COLLECTION].update_one({"user_id": user["user_id"]}, {"$set": updates})
    return locked, retry_after


async def reset_login_failures(user_id: str) -> None:
    """Clear login failure counters after successful authentication."""
    db = get_database()
    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {"$set": {"failed_login_attempts": 0, "locked_until": None}},
    )


async def set_totp_pending_secret(
    user_id: str,
    *,
    pending_secret_encrypted: str,
    recovery_hashes: list[str],
) -> None:
    """Store unverified TOTP seed & hashed recovery codes prior to enable confirmation."""
    db = get_database()
    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {
            "$set": {
                "totp_pending_secret_encrypted": pending_secret_encrypted,
                "recovery_codes_hashes": recovery_hashes,
            }
        },
    )


async def enable_totp(user_id: str, secret_encrypted: str) -> None:
    """Activate TOTP 2FA on user account and clear pending seed."""
    db = get_database()
    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {
            "$set": {
                "totp_enabled": True,
                "totp_secret_encrypted": secret_encrypted,
                "totp_pending_secret_encrypted": None,
            }
        },
    )


async def disable_totp(user_id: str) -> None:
    """Disable TOTP 2FA and remove stored TOTP secret and recovery hashes."""
    db = get_database()
    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {
            "$set": {
                "totp_enabled": False,
                "totp_secret_encrypted": None,
                "totp_pending_secret_encrypted": None,
                "recovery_codes_hashes": [],
            }
        },
    )


async def consume_recovery_code(user_id: str, code_hash: str) -> bool:
    """Atomically verify and remove a one-time recovery code hash from user account."""
    db = get_database()
    res = await db[COLLECTION].update_one(
        {"user_id": user_id, "recovery_codes_hashes": code_hash},
        {"$pull": {"recovery_codes_hashes": code_hash}},
    )
    return int(res.modified_count) > 0
