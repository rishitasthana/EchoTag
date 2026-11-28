"""
EchoTag — User model and MongoDB CRUD helpers.
Collection: users
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.database import get_database

COLLECTION = "users"


async def create_user(
    email: str,
    password_hash: str,
    name: str,
    tier: str = "Pro",
) -> dict[str, Any]:
    """Create a new user document in MongoDB."""
    db = get_database()
    user_id = str(uuid.uuid4())
    doc = {
        "user_id": user_id,
        "email": email.strip().lower(),
        "password_hash": password_hash,
        "name": name.strip(),
        "tier": tier,
        "created_at": datetime.now(UTC),
        "avatar_url": None,
    }
    await db[COLLECTION].insert_one(doc)
    doc.pop("_id", None)
    doc.pop("password_hash", None)
    return doc


async def get_user_by_email(email: str) -> dict[str, Any] | None:
    """Fetch user by email (case-insensitive)."""
    db = get_database()
    return await db[COLLECTION].find_one(
        {"email": email.strip().lower()},
        {"_id": 0},
    )


async def get_user_by_id(user_id: str) -> dict[str, Any] | None:
    """Fetch public user document by user_id."""
    db = get_database()
    return await db[COLLECTION].find_one(
        {"user_id": user_id},
        {"_id": 0, "password_hash": 0},
    )


async def update_user_profile(user_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    """Update profile fields for a user."""
    db = get_database()
    allowed = {"name", "tier", "avatar_url"}
    safe_updates = {k: v for k, v in updates.items() if k in allowed}
    if not safe_updates:
        return await get_user_by_id(user_id)

    await db[COLLECTION].update_one(
        {"user_id": user_id},
        {"$set": safe_updates},
    )
    return await get_user_by_id(user_id)
