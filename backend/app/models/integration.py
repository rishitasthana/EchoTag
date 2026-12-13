"""
EchoTag — Per-User External Integration Configs (Email Digest, Slack, Notion).

Secrets are encrypted at rest with `encrypt_secret` and NEVER returned to the UI.
"""
from __future__ import annotations

from datetime import UTC, datetime

from app.core.config import settings
from app.core.database import get_database
from app.core.security import decrypt_secret, encrypt_secret, mask_secret

INTEGRATIONS_COL = "user_integrations"


def _public_view(user_id: str, doc: dict | None) -> dict:
    doc = doc or {}
    slack_raw = decrypt_secret(doc.get("slack_webhook_enc") or "") or settings.SLACK_DEFAULT_WEBHOOK_URL
    notion_raw = decrypt_secret(doc.get("notion_token_enc") or "") or settings.NOTION_API_KEY
    smtp_ready = bool((settings.SMTP_HOST or "").strip() and (settings.SMTP_FROM or settings.SMTP_USER or "").strip())

    return {
        "user_id": user_id,
        "email_enabled": bool(doc.get("email_enabled", False)),
        "email_to": doc.get("email_to") or "",
        "smtp_configured": smtp_ready,
        "slack_enabled": bool(doc.get("slack_enabled", False)),
        "has_slack_webhook": bool(slack_raw),
        "slack_webhook_masked": doc.get("slack_webhook_masked") or (mask_secret(slack_raw) if slack_raw else ""),
        "notion_enabled": bool(doc.get("notion_enabled", False)),
        "notion_parent_page_id": doc.get("notion_parent_page_id") or settings.NOTION_DEFAULT_PARENT_PAGE_ID or "",
        "has_notion_token": bool(notion_raw),
        "notion_token_masked": doc.get("notion_token_masked") or (mask_secret(notion_raw) if notion_raw else ""),
        "updated_at": doc.get("updated_at"),
    }


async def get_user_integration_settings(user_id: str, *, include_secrets: bool = False) -> dict:
    """Return user's integration preferences; secrets stay hidden unless `include_secrets=True`."""
    db = get_database()
    doc = await db[INTEGRATIONS_COL].find_one({"user_id": user_id}, {"_id": 0})
    view = _public_view(user_id, doc)
    if include_secrets:
        doc = doc or {}
        view["slack_webhook_url"] = (
            decrypt_secret(doc.get("slack_webhook_enc") or "") or settings.SLACK_DEFAULT_WEBHOOK_URL
        ).strip()
        view["notion_token"] = (
            decrypt_secret(doc.get("notion_token_enc") or "") or settings.NOTION_API_KEY
        ).strip()
    return view


async def upsert_user_integration_settings(user_id: str, payload: dict) -> dict:
    """Update non-secret flags and optional write-only secrets for `user_id`."""
    db = get_database()
    existing = await db[INTEGRATIONS_COL].find_one({"user_id": user_id}, {"_id": 0}) or {}

    update_fields: dict = {
        "user_id": user_id,
        "email_enabled": bool(payload.get("email_enabled", existing.get("email_enabled", False))),
        "email_to": (
            payload["email_to"].strip()
            if payload.get("email_to") is not None
            else (existing.get("email_to") or "")
        ),
        "slack_enabled": bool(payload.get("slack_enabled", existing.get("slack_enabled", False))),
        "notion_enabled": bool(payload.get("notion_enabled", existing.get("notion_enabled", False))),
        "notion_parent_page_id": (
            payload["notion_parent_page_id"].strip()
            if payload.get("notion_parent_page_id") is not None
            else (existing.get("notion_parent_page_id") or "")
        ),
        "updated_at": datetime.now(UTC),
    }

    if payload.get("clear_slack_webhook"):
        update_fields["slack_webhook_enc"] = ""
        update_fields["slack_webhook_masked"] = ""
    elif payload.get("slack_webhook_url"):
        raw_slack = payload["slack_webhook_url"].strip()
        update_fields["slack_webhook_enc"] = encrypt_secret(raw_slack)
        update_fields["slack_webhook_masked"] = mask_secret(raw_slack)
    else:
        update_fields["slack_webhook_enc"] = existing.get("slack_webhook_enc") or ""
        update_fields["slack_webhook_masked"] = existing.get("slack_webhook_masked") or ""

    if payload.get("clear_notion_token"):
        update_fields["notion_token_enc"] = ""
        update_fields["notion_token_masked"] = ""
    elif payload.get("notion_token"):
        raw_notion = payload["notion_token"].strip()
        update_fields["notion_token_enc"] = encrypt_secret(raw_notion)
        update_fields["notion_token_masked"] = mask_secret(raw_notion)
    else:
        update_fields["notion_token_enc"] = existing.get("notion_token_enc") or ""
        update_fields["notion_token_masked"] = existing.get("notion_token_masked") or ""

    await db[INTEGRATIONS_COL].update_one(
        {"user_id": user_id},
        {"$set": update_fields},
        upsert=True,
    )
    return _public_view(user_id, update_fields)
