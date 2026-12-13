"""
EchoTag — Podcast RSS Subscriptions & Watch-Dir Dedupe Model (MongoDB).
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from app.core.database import get_database

SUBSCRIPTIONS_COL = "subscriptions"
WATCH_INGESTED_COL = "watch_ingested"


def _serialize_subscription(doc: dict) -> dict:
    return {
        "sub_id": doc["sub_id"],
        "user_id": doc["user_id"],
        "feed_url": doc["feed_url"],
        "title": doc.get("title") or doc["feed_url"],
        "output_lens": doc.get("output_lens") or "podcast",
        "auto_generate_lens": bool(doc.get("auto_generate_lens", True)),
        "active": bool(doc.get("active", True)),
        "last_checked_at": doc.get("last_checked_at"),
        "last_error": doc.get("last_error"),
        "ingested_count": int(doc.get("ingested_count") or len(doc.get("seen_episodes") or [])),
        "created_at": doc.get("created_at"),
    }


async def count_user_subscriptions(user_id: str) -> int:
    db = get_database()
    return int(await db[SUBSCRIPTIONS_COL].count_documents({"user_id": user_id}))


async def create_subscription(
    user_id: str,
    feed_url: str,
    title: str | None = None,
    output_lens: str = "podcast",
    auto_generate_lens: bool = True,
) -> dict:
    """Create a podcast RSS feed subscription for `user_id`."""
    db = get_database()
    sub_id = str(uuid.uuid4())
    lens = output_lens if output_lens in ("overview", "study", "meeting", "podcast") else "podcast"
    doc = {
        "sub_id": sub_id,
        "user_id": user_id,
        "feed_url": feed_url.strip(),
        "title": (title or "").strip() or feed_url.strip(),
        "output_lens": lens,
        "auto_generate_lens": bool(auto_generate_lens),
        "active": True,
        "last_checked_at": None,
        "last_error": None,
        "seen_episodes": [],
        "ingested_count": 0,
        "created_at": datetime.now(UTC),
    }
    await db[SUBSCRIPTIONS_COL].insert_one(dict(doc))
    return _serialize_subscription(doc)


async def list_subscriptions(user_id: str | None = None) -> list[dict]:
    """List RSS subscriptions for a user (or all active subscriptions if `user_id` is None)."""
    db = get_database()
    query = {"user_id": user_id} if user_id else {"active": True}
    cursor = db[SUBSCRIPTIONS_COL].find(query, {"_id": 0}).sort("created_at", -1)
    docs = await cursor.to_list(length=200)
    return [_serialize_subscription(d) for d in docs]


async def get_subscription_raw(sub_id: str) -> dict | None:
    db = get_database()
    return await db[SUBSCRIPTIONS_COL].find_one({"sub_id": sub_id}, {"_id": 0})


async def delete_subscription(user_id: str, sub_id: str) -> bool:
    db = get_database()
    res = await db[SUBSCRIPTIONS_COL].delete_one({"sub_id": sub_id, "user_id": user_id})
    return res.deleted_count > 0


async def update_subscription_poll_state(
    sub_id: str,
    *,
    title: str | None = None,
    last_error: str | None = None,
    add_seen_keys: list[str] | None = None,
    new_ingested: int = 0,
) -> None:
    db = get_database()
    set_fields: dict = {
        "last_checked_at": datetime.now(UTC),
        "last_error": last_error[:300] if last_error else None,
    }
    if title:
        set_fields["title"] = title[:160]

    update_op: dict = {"$set": set_fields}
    if add_seen_keys:
        update_op["$addToSet"] = {"seen_episodes": {"$each": add_seen_keys}}
    if new_ingested > 0:
        update_op["$inc"] = {"ingested_count": int(new_ingested)}

    await db[SUBSCRIPTIONS_COL].update_one({"sub_id": sub_id}, update_op)


async def has_watch_file_been_ingested(sha256: str) -> bool:
    db = get_database()
    doc = await db[WATCH_INGESTED_COL].find_one({"sha256": sha256}, {"_id": 1})
    return doc is not None


async def mark_watch_file_ingested(sha256: str, filename: str, job_id: str) -> None:
    db = get_database()
    await db[WATCH_INGESTED_COL].update_one(
        {"sha256": sha256},
        {
            "$set": {
                "sha256": sha256,
                "filename": filename,
                "job_id": job_id,
                "ingested_at": datetime.now(UTC),
            }
        },
        upsert=True,
    )
