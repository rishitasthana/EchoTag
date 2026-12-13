"""
EchoTag — Webhook Subscriptions & Delivery Log Model (MongoDB).
"""
from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime

from app.core.database import get_database
from app.core.security import decrypt_secret, encrypt_secret, mask_secret

WEBHOOKS_COL = "webhooks"
DELIVERIES_COL = "webhook_deliveries"
VALID_WEBHOOK_EVENTS = ("job.completed", "job.failed")


def _serialize_webhook(doc: dict) -> dict:
    return {
        "webhook_id": doc["webhook_id"],
        "user_id": doc["user_id"],
        "url": doc["url"],
        "events": list(doc.get("events") or ["job.completed", "job.failed"]),
        "active": bool(doc.get("active", True)),
        "has_secret": bool(doc.get("secret_enc")),
        "secret_preview": doc.get("secret_preview") or "",
        "created_at": doc.get("created_at"),
    }


def _serialize_delivery(doc: dict) -> dict:
    return {
        "delivery_id": doc["delivery_id"],
        "webhook_id": doc["webhook_id"],
        "user_id": doc["user_id"],
        "job_id": doc.get("job_id") or "",
        "event": doc.get("event") or "",
        "status": doc.get("status") or "pending",
        "attempt": int(doc.get("attempt") or 1),
        "http_status": doc.get("http_status"),
        "error": doc.get("error"),
        "response_excerpt": doc.get("response_excerpt"),
        "created_at": doc.get("created_at"),
        "delivered_at": doc.get("delivered_at"),
    }


async def create_webhook(
    user_id: str,
    url: str,
    events: list[str] | None = None,
    secret: str | None = None,
) -> tuple[dict, str]:
    """Register a user webhook endpoint with encrypted HMAC-SHA256 signing secret."""
    db = get_database()
    clean_events = [e for e in (events or list(VALID_WEBHOOK_EVENTS)) if e in VALID_WEBHOOK_EVENTS]
    if not clean_events:
        clean_events = list(VALID_WEBHOOK_EVENTS)
    dedup_events = list(dict.fromkeys(clean_events))

    raw_secret = (secret or "").strip() or f"whsec_{secrets.token_urlsafe(24)}"
    doc = {
        "webhook_id": str(uuid.uuid4()),
        "user_id": user_id,
        "url": url.strip(),
        "events": dedup_events,
        "active": True,
        "secret_enc": encrypt_secret(raw_secret),
        "secret_preview": mask_secret(raw_secret),
        "created_at": datetime.now(UTC),
    }
    await db[WEBHOOKS_COL].insert_one(dict(doc))
    return _serialize_webhook(doc), raw_secret


async def list_webhooks(user_id: str) -> list[dict]:
    """List user webhooks without exposing plaintext signing secrets."""
    db = get_database()
    cursor = db[WEBHOOKS_COL].find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1)
    docs = await cursor.to_list(length=100)
    return [_serialize_webhook(d) for d in docs]


async def get_webhook(webhook_id: str, *, include_secret: bool = False) -> dict | None:
    """Fetch a single webhook by id."""
    db = get_database()
    doc = await db[WEBHOOKS_COL].find_one({"webhook_id": webhook_id}, {"_id": 0})
    if not doc:
        return None
    if include_secret:
        data = _serialize_webhook(doc)
        data["secret"] = decrypt_secret(doc.get("secret_enc") or "")
        return data
    return _serialize_webhook(doc)


async def get_webhooks_for_event(user_id: str, event: str) -> list[dict]:
    """Fetch active webhooks for `(user_id, event)` with decrypted secrets for dispatcher use."""
    db = get_database()
    cursor = db[WEBHOOKS_COL].find(
        {"user_id": user_id, "active": True, "events": event},
        {"_id": 0},
    )
    docs = await cursor.to_list(length=100)
    results = []
    for d in docs:
        item = _serialize_webhook(d)
        item["secret"] = decrypt_secret(d.get("secret_enc") or "")
        results.append(item)
    return results


async def delete_webhook(user_id: str, webhook_id: str) -> bool:
    """Delete an owned webhook subscription."""
    db = get_database()
    res = await db[WEBHOOKS_COL].delete_one({"webhook_id": webhook_id, "user_id": user_id})
    return res.deleted_count > 0


async def create_webhook_delivery(
    webhook_id: str,
    user_id: str,
    event: str,
    job_id: str = "",
    attempt: int = 1,
) -> dict:
    """Create a delivery log entry."""
    db = get_database()
    doc = {
        "delivery_id": str(uuid.uuid4()),
        "webhook_id": webhook_id,
        "user_id": user_id,
        "job_id": job_id,
        "event": event,
        "status": "pending",
        "attempt": attempt,
        "http_status": None,
        "error": None,
        "response_excerpt": None,
        "created_at": datetime.now(UTC),
        "delivered_at": None,
    }
    await db[DELIVERIES_COL].insert_one(dict(doc))
    return _serialize_delivery(doc)


async def update_webhook_delivery(
    delivery_id: str,
    *,
    status: str,
    attempt: int,
    http_status: int | None = None,
    error: str | None = None,
    response_excerpt: str | None = None,
) -> None:
    """Update delivery status after an attempt."""
    db = get_database()
    update_fields: dict = {
        "status": status,
        "attempt": attempt,
        "http_status": http_status,
        "error": error[:400] if error else None,
        "response_excerpt": response_excerpt[:400] if response_excerpt else None,
    }
    if status == "delivered":
        update_fields["delivered_at"] = datetime.now(UTC)
    await db[DELIVERIES_COL].update_one(
        {"delivery_id": delivery_id},
        {"$set": update_fields},
    )


async def list_webhook_deliveries(user_id: str, webhook_id: str, limit: int = 25) -> list[dict]:
    """List recent deliveries for an owned webhook."""
    db = get_database()
    cursor = (
        db[DELIVERIES_COL]
        .find({"user_id": user_id, "webhook_id": webhook_id}, {"_id": 0})
        .sort("created_at", -1)
    )
    docs = await cursor.to_list(length=max(1, min(100, limit)))
    return [_serialize_delivery(d) for d in docs]
