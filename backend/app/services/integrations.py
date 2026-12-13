"""
EchoTag — External Integrations: SMTP Email Digest, Slack Webhook, Notion Export (Phase 9).

Secrets stay server-side in backend/.env or encrypted user_integrations records.
"""
from __future__ import annotations

import smtplib
from email.message import EmailMessage

import httpx
from app.core.config import settings
from app.core.storage import validate_safe_remote_url
from app.models.integration import get_user_integration_settings
from fastapi import HTTPException
from pipeline.lens_common import fmt_time


def _build_digest_text_and_html(job: dict) -> tuple[str, str, str]:
    title = job.get("title") or (job.get("filename") or "EchoTag Recording").rsplit(".", 1)[0]
    subject = f"EchoTag Digest: {title}"
    summary = (
        job.get("summary")
        or ((job.get("lens_outputs") or {}).get("overview") or {}).get("items", {}).get("summary")
        or "Transcription and semantic chapters are ready."
    )
    chapters = job.get("chapters") or []
    action_items = job.get("action_items") or []

    txt_lines = [subject, "=" * len(subject), "", summary, ""]
    if chapters:
        txt_lines.append("Chapters:")
        for i, ch in enumerate(chapters[:10], 1):
            ts = fmt_time(float(ch.get("start") or 0))
            txt_lines.append(f"  {i}. [{ts}] {ch.get('title', 'Chapter')} - {ch.get('summary', '')}")
        txt_lines.append("")
    if action_items:
        txt_lines.append("Action Items:")
        for act in action_items[:10]:
            mark = "x" if (act.get("completed") or act.get("done")) else " "
            txt_lines.append(f"  [{mark}] {act.get('owner') or 'Team'}: {act.get('task', '')}")

    ch_html = "".join(
        f"<li><strong>[{fmt_time(float(ch.get('start') or 0))}] {ch.get('title', 'Chapter')}</strong>"
        f": {ch.get('summary', '')}</li>"
        for ch in chapters[:10]
    )
    act_html = "".join(
        f"<li><strong>{act.get('owner') or 'Team'}:</strong> {act.get('task', '')}</li>"
        for act in action_items[:10]
    )
    html = (
        f"<h2>{title}</h2>"
        f"<p>{summary}</p>"
        + (f"<h3>Chapters</h3><ul>{ch_html}</ul>" if ch_html else "")
        + (f"<h3>Action Items</h3><ul>{act_html}</ul>" if act_html else "")
    )
    return subject, "\n".join(txt_lines), html


def send_smtp_email(recipient: str, subject: str, body_text: str, body_html: str | None = None) -> dict:
    """Send an email via configured SMTP settings."""
    host = (settings.SMTP_HOST or "").strip()
    sender = (settings.SMTP_FROM or settings.SMTP_USER or "").strip()
    if not host or not sender:
        raise HTTPException(
            status_code=400,
            detail="SMTP is not configured on this server (set SMTP_HOST and SMTP_FROM in backend/.env).",
        )
    to_addr = (recipient or "").strip()
    if not to_addr or "@" not in to_addr:
        raise HTTPException(status_code=422, detail="Provide a valid destination email address.")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_addr
    msg.set_content(body_text)
    if body_html:
        msg.add_alternative(body_html, subtype="html")

    with smtplib.SMTP(host, int(settings.SMTP_PORT or 587), timeout=15) as smtp:
        if settings.SMTP_USE_TLS:
            smtp.starttls()
        if (settings.SMTP_USER or "").strip() and (settings.SMTP_PASSWORD or "").strip():
            smtp.login(settings.SMTP_USER.strip(), settings.SMTP_PASSWORD)
        smtp.send_message(msg)

    return {"status": "sent", "provider": "email", "recipient": to_addr}


async def send_slack_message(webhook_url: str, title: str, text: str, fields: list[dict] | None = None) -> dict:
    """Validate Slack webhook URL against SSRF and post a formatted Slack message."""
    clean_url = (webhook_url or "").strip()
    if not clean_url:
        raise HTTPException(status_code=400, detail="Slack webhook URL is not configured.")
    validate_safe_remote_url(clean_url)

    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": title[:150]}},
        {"type": "section", "text": {"type": "mrkdwn", "text": text[:2800]}},
    ]
    if fields:
        blocks.append({
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*{f['label']}*\n{f['value']}"[:1900]}
                for f in fields[:10]
            ],
        })

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        resp = await client.post(clean_url, json={"text": f"{title}\n{text}", "blocks": blocks})
        if resp.is_redirect and "location" in resp.headers:
            validate_safe_remote_url(resp.headers["location"])
        if resp.status_code < 200 or resp.status_code >= 300:
            raise HTTPException(status_code=502, detail=f"Slack webhook returned HTTP {resp.status_code}.")
    return {"status": "sent", "provider": "slack", "http_status": resp.status_code}


def markdown_to_notion_blocks(markdown_text: str) -> list[dict]:
    """
    Convert structured Markdown (headings, bullets, numbered items, quotes, checklists,
    and paragraphs) into Notion API block payloads capped safely under Notion limits.
    """
    blocks: list[dict] = []
    for raw_line in (markdown_text or "").splitlines():
        line = raw_line.strip()
        if not line or line == "---":
            continue

        def _rt(content: str) -> list[dict]:
            return [{"type": "text", "text": {"content": content[:1900]}}]

        if line.startswith("### "):
            blocks.append({"object": "block", "type": "heading_3", "heading_3": {"rich_text": _rt(line[4:])}})
        elif line.startswith("## "):
            blocks.append({"object": "block", "type": "heading_2", "heading_2": {"rich_text": _rt(line[3:])}})
        elif line.startswith("# "):
            blocks.append({"object": "block", "type": "heading_1", "heading_1": {"rich_text": _rt(line[2:])}})
        elif line.startswith(("- [x] ", "- [X] ")):
            blocks.append({"object": "block", "type": "to_do", "to_do": {"rich_text": _rt(line[6:]), "checked": True}})
        elif line.startswith("- [ ] "):
            blocks.append({"object": "block", "type": "to_do", "to_do": {"rich_text": _rt(line[6:]), "checked": False}})
        elif line.startswith(("- ", "* ")):
            blocks.append({"object": "block", "type": "bulleted_list_item", "bulleted_list_item": {"rich_text": _rt(line[2:])}})
        elif line.startswith("> "):
            blocks.append({"object": "block", "type": "quote", "quote": {"rich_text": _rt(line[2:])}})
        else:
            blocks.append({"object": "block", "type": "paragraph", "paragraph": {"rich_text": _rt(line)}})

        if len(blocks) >= 95:
            break
    return blocks


def job_to_notion_markdown(job: dict) -> str:
    """Render a job into clean Markdown ready for `markdown_to_notion_blocks`."""
    title = job.get("title") or (job.get("filename") or "EchoTag Recording").rsplit(".", 1)[0]
    summary = job.get("summary") or "Structured EchoTag summary."
    lines = [f"# {title}", "", "## Summary", summary, ""]

    chapters = job.get("chapters") or []
    if chapters:
        lines.append("## Chapters")
        for idx, ch in enumerate(chapters, 1):
            ts = fmt_time(float(ch.get("start") or 0))
            lines.append(f"### {idx}. {ch.get('title', f'Chapter {idx}')} ({ts})")
            if ch.get("summary"):
                lines.append(f"> {ch['summary']}")
        lines.append("")

    actions = job.get("action_items") or []
    if actions:
        lines.append("## Action Items")
        for act in actions:
            mark = "x" if (act.get("completed") or act.get("done")) else " "
            lines.append(f"- [{mark}] {act.get('owner') or 'Team'}: {act.get('task', '')}")
        lines.append("")

    return "\n".join(lines)


async def export_markdown_to_notion(
    notion_token: str,
    parent_page_id: str,
    title: str,
    markdown_text: str,
) -> dict:
    """Create a Notion child page populated with converted Markdown blocks."""
    token = (notion_token or "").strip()
    page_id = (parent_page_id or "").strip()
    if not token or not page_id:
        raise HTTPException(
            status_code=400,
            detail="Notion integration token and parent page ID are required.",
        )

    blocks = markdown_to_notion_blocks(markdown_text)
    payload = {
        "parent": {"page_id": page_id},
        "properties": {
            "title": {
                "title": [{"type": "text", "text": {"content": (title or "EchoTag Recording")[:180]}}]
            }
        },
        "children": blocks,
    }
    headers = {
        "Authorization": f"Bearer {token}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post("https://api.notion.com/v1/pages", json=payload, headers=headers)
        if resp.status_code < 200 or resp.status_code >= 300:
            raise HTTPException(
                status_code=502,
                detail=f"Notion API returned HTTP {resp.status_code}: {resp.text[:200]}",
            )
        body = resp.json()
    return {
        "status": "exported",
        "provider": "notion",
        "notion_page_id": body.get("id", ""),
        "url": body.get("url", ""),
        "blocks_count": len(blocks),
    }


async def send_job_email_digest(user_id: str, job: dict, recipient_override: str | None = None) -> dict:
    cfg = await get_user_integration_settings(user_id, include_secrets=False)
    to_addr = (recipient_override or cfg.get("email_to") or "").strip()
    subject, text_body, html_body = _build_digest_text_and_html(job)
    return send_smtp_email(to_addr, subject, text_body, html_body)


async def send_job_to_slack(user_id: str, job: dict) -> dict:
    cfg = await get_user_integration_settings(user_id, include_secrets=True)
    title = job.get("title") or (job.get("filename") or "EchoTag Recording").rsplit(".", 1)[0]
    summary = job.get("summary") or "Recording processed and indexed."
    fields = [
        {"label": "Chapters", "value": str(len(job.get("chapters") or []))},
        {"label": "Action Items", "value": str(len(job.get("action_items") or []))},
    ]
    return await send_slack_message(cfg.get("slack_webhook_url") or "", title, summary, fields=fields)


async def export_job_to_notion(user_id: str, job: dict, parent_page_id_override: str | None = None) -> dict:
    cfg = await get_user_integration_settings(user_id, include_secrets=True)
    title = job.get("title") or (job.get("filename") or "EchoTag Recording").rsplit(".", 1)[0]
    parent_id = (parent_page_id_override or cfg.get("notion_parent_page_id") or "").strip()
    md = job_to_notion_markdown(job)
    return await export_markdown_to_notion(cfg.get("notion_token") or "", parent_id, title, md)
