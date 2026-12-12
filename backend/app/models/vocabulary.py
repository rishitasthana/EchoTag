"""
EchoTag — Per-user custom vocabulary model and CRUD helpers.
MongoDB collection: vocabulary
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.database import get_database

COLLECTION = "vocabulary"


async def list_vocabulary_terms(user_id: str) -> list[dict[str, Any]]:
    """List custom vocabulary terms owned by `user_id`, newest first."""
    if not user_id:
        return []
    db = get_database()
    cursor = db[COLLECTION].find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1)
    return await cursor.to_list(length=500)


async def add_vocabulary_term(user_id: str, term: str, category: str = "General") -> dict[str, Any]:
    """Create or return an existing term entry scoped to `user_id`."""
    cleaned = term.strip()
    cat = (category or "General").strip() or "General"
    db = get_database()
    existing = await db[COLLECTION].find_one(
        {"user_id": user_id, "term_lower": cleaned.lower()},
        {"_id": 0},
    )
    if existing:
        existing.pop("term_lower", None)
        return existing

    doc = {
        "term_id": str(uuid.uuid4()),
        "user_id": user_id,
        "term": cleaned,
        "term_lower": cleaned.lower(),
        "category": cat,
        "created_at": datetime.now(UTC),
    }
    await db[COLLECTION].insert_one(dict(doc))
    doc.pop("_id", None)
    doc.pop("term_lower", None)
    return doc


async def update_vocabulary_term(
    user_id: str,
    term_id: str,
    term: str,
    category: str | None = None,
) -> dict[str, Any] | None:
    """Update an owned custom vocabulary term. Returns None if not found/not owned."""
    db = get_database()
    cleaned = term.strip()
    update: dict[str, Any] = {"term": cleaned, "term_lower": cleaned.lower()}
    if category is not None:
        update["category"] = category.strip() or "General"
    res = await db[COLLECTION].update_one(
        {"term_id": term_id, "user_id": user_id},
        {"$set": update},
    )
    if res.matched_count == 0:
        return None
    doc = await db[COLLECTION].find_one(
        {"term_id": term_id, "user_id": user_id},
        {"_id": 0, "term_lower": 0},
    )
    return doc


async def delete_vocabulary_term(user_id: str, term_id: str) -> bool:
    """Delete a custom vocabulary term owned by `user_id`."""
    db = get_database()
    res = await db[COLLECTION].delete_one({"term_id": term_id, "user_id": user_id})
    return res.deleted_count > 0
