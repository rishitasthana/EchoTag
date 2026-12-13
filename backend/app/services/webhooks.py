"""
EchoTag — Outbound Webhook Signing & SSRF-Safe Delivery Service (Phase 9).

Signs payloads with HMAC-SHA256 (`X-EchoTag-Signature: sha256=<hex>`), validates
target URLs against SSRF (including redirect targets), records attempts in
`webhook_deliveries`, and supports Celery retries with exponential backoff.
"""
from __future__ import annotations

import hashlib
import hmac
import json
from datetime import UTC, datetime
from urllib.parse import urljoin

import httpx
from app.core.storage import validate_safe_remote_url
from app.models.webhook import (
    create_webhook_delivery,
    get_webhooks_for_event,
    update_webhook_delivery,
)
from fastapi import HTTPException


def compute_webhook_signature(secret: str, payload_bytes: bytes) -> str:
    """Compute HMAC-SHA256 signature header value `sha256=<hexdigest>`."""
    digest = hmac.new(
        (secret or "").encode("utf-8"),
        payload_bytes,
        hashlib.sha256,
    ).hexdigest()
    return f"sha256={digest}"


async def _post_ssrf_safe_json(
    url: str,
    body_bytes: bytes,
    headers: dict[str, str],
    timeout_s: float = 10.0,
) -> httpx.Response:
    """
    Validate target URL against SSRF before connecting and check any 3xx redirect
    hops so attackers cannot redirect webhooks onto localhost/private networks.
    """
    current_url = url
    max_hops = 3
    async with httpx.AsyncClient(timeout=timeout_s, follow_redirects=False) as client:
        for _ in range(max_hops + 1):
            validate_safe_remote_url(current_url)
            resp = await client.post(current_url, content=body_bytes, headers=headers)
            if resp.is_redirect and "location" in resp.headers:
                current_url = urljoin(current_url, resp.headers["location"])
                validate_safe_remote_url(current_url)
                continue
            return resp
    raise HTTPException(status_code=400, detail="Webhook target exceeded maximum redirect hops.")


async def deliver_single_webhook(
    webhook: dict,
    event: str,
    payload_data: dict,
    *,
    job_id: str = "",
    attempt: int = 1,
    delivery_id: str | None = None,
) -> dict:
    """
    Deliver one signed webhook event synchronously (inside async loop) and record outcome.
    Returns updated delivery summary `{delivery_id, status, http_status, error, attempt}`.
    """
    if delivery_id is None:
        delivery_doc = await create_webhook_delivery(
            webhook_id=webhook["webhook_id"],
            user_id=webhook["user_id"],
            event=event,
            job_id=job_id,
            attempt=attempt,
        )
        delivery_id = delivery_doc["delivery_id"]

    envelope = {
        "delivery_id": delivery_id,
        "event": event,
        "timestamp": datetime.now(UTC).isoformat(),
        "data": payload_data,
    }
    body_bytes = json.dumps(envelope, separators=(",", ":"), default=str).encode("utf-8")
    sig = compute_webhook_signature(webhook.get("secret") or "", body_bytes)

    headers = {
        "Content-Type": "application/json",
        "User-Agent": "EchoTag-Webhooks/1.0",
        "X-EchoTag-Event": event,
        "X-EchoTag-Delivery": delivery_id,
        "X-EchoTag-Signature": sig,
    }

    try:
        resp = await _post_ssrf_safe_json(webhook["url"], body_bytes, headers)
        excerpt = (resp.text or "")[:300]
        if 200 <= resp.status_code < 300:
            await update_webhook_delivery(
                delivery_id,
                status="delivered",
                attempt=attempt,
                http_status=resp.status_code,
                error=None,
                response_excerpt=excerpt,
            )
            return {
                "delivery_id": delivery_id,
                "status": "delivered",
                "http_status": resp.status_code,
                "error": None,
                "attempt": attempt,
            }

        err_msg = f"HTTP {resp.status_code}"
        await update_webhook_delivery(
            delivery_id,
            status="failed",
            attempt=attempt,
            http_status=resp.status_code,
            error=err_msg,
            response_excerpt=excerpt,
        )
        return {
            "delivery_id": delivery_id,
            "status": "failed",
            "http_status": resp.status_code,
            "error": err_msg,
            "attempt": attempt,
        }
    except Exception as exc:  # noqa: BLE001
        err_str = f"{type(exc).__name__}: {getattr(exc, 'detail', str(exc))}"
        await update_webhook_delivery(
            delivery_id,
            status="failed",
            attempt=attempt,
            http_status=None,
            error=err_str,
        )
        return {
            "delivery_id": delivery_id,
            "status": "failed",
            "http_status": None,
            "error": err_str,
            "attempt": attempt,
        }


async def queue_or_deliver_job_webhooks(
    user_id: str | None,
    event: str,
    job_id: str,
    summary_data: dict,
    *,
    use_celery: bool = True,
) -> int:
    """
    Enqueue Celery delivery tasks (or deliver inline if broker unavailable) for all
    active user webhooks matching `event`. Returns number of webhooks dispatched.
    """
    if not user_id:
        return 0
    hooks = await get_webhooks_for_event(user_id, event)
    if not hooks:
        return 0

    for hook in hooks:
        delivery_doc = await create_webhook_delivery(
            webhook_id=hook["webhook_id"],
            user_id=user_id,
            event=event,
            job_id=job_id,
            attempt=1,
        )
        if use_celery:
            try:
                from app.worker.tasks import deliver_webhook_task

                deliver_webhook_task.delay(
                    hook["webhook_id"],
                    event,
                    summary_data,
                    job_id,
                    delivery_doc["delivery_id"],
                )
                continue
            except Exception as celery_exc:  # noqa: BLE001
                print(f"[webhooks] Celery dispatch fallback ({celery_exc})")

        await deliver_single_webhook(
            hook,
            event,
            summary_data,
            job_id=job_id,
            attempt=1,
            delivery_id=delivery_doc["delivery_id"],
        )

    return len(hooks)
