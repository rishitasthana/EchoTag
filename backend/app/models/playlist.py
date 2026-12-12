"""
EchoTag — Topic Playlists model and CRUD helpers.
MongoDB collection: playlists
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.database import get_database

COLLECTION = "playlists"


async def create_playlist(
    user_id: str,
    query: str,
    title: str,
    clips: list[dict[str, Any]],
) -> dict[str, Any]:
    """Persist an ordered cross-recording chapter playlist owned by `user_id`."""
    db = get_database()
    doc = {
        "playlist_id": str(uuid.uuid4()),
        "user_id": user_id,
        "query": query.strip(),
        "title": title.strip(),
        "clips": clips,
        "created_at": datetime.now(UTC),
    }
    await db[COLLECTION].insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


async def list_playlists(user_id: str) -> list[dict[str, Any]]:
    """List playlists owned by `user_id`, newest first."""
    if not user_id:
        return []
    db = get_database()
    cursor = db[COLLECTION].find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1)
    return await cursor.to_list(length=100)


async def get_playlist(user_id: str, playlist_id: str) -> dict[str, Any] | None:
    """Fetch an owned playlist by `playlist_id`."""
    if not user_id:
        return None
    db = get_database()
    return await db[COLLECTION].find_one(
        {"playlist_id": playlist_id, "user_id": user_id},
        {"_id": 0},
    )


async def delete_playlist(user_id: str, playlist_id: str) -> bool:
    """Delete an owned playlist by `playlist_id`."""
    if not user_id:
        return False
    db = get_database()
    res = await db[COLLECTION].delete_one({"playlist_id": playlist_id, "user_id": user_id})
    return res.deleted_count > 0
