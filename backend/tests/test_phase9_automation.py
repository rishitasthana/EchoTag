"""
EchoTag — Phase 9 Automation & Integrations Tests:
- Scoped API keys (X-API-Key, hashed storage, read/write scopes, per-key rate limits, revoke)
- Webhooks (HMAC-SHA256 signing, SSRF validation, test delivery logs, retry handling)
- Podcast RSS subscriptions (feedparser, guid+SHA-256 dedupe, caps, Check now, optional WATCH_DIR)
- PII redaction (transcript/shared/export toggles + counts while preserving original DB record)
- Integrations (SMTP email digest, Slack webhook, Notion block export, secret masking)
"""
from __future__ import annotations

import asyncio
import hashlib
import shutil
import uuid
import wave
from pathlib import Path

import httpx
from app.core.config import settings
from app.core.database import get_database
from app.core.rate_limit import reset_rate_limits
from app.main import app
from app.models.job import (
    create_job,
    create_share_token,
    delete_job,
    get_job,
    update_job_results,
    update_job_status,
    update_job_transcript,
)
from app.services.integrations import markdown_to_notion_blocks
from app.services.rss_feeds import (
    check_rss_subscription,
    parse_rss_episodes,
    poll_watch_directory,
)
from app.services.webhooks import compute_webhook_signature
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def _create_user_token(email: str, name: str) -> tuple[str, str]:
    resp = client.post("/api/v1/auth/signup", json={"email": email, "password": "Password123!", "name": name})
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["user"]["user_id"], data["access_token"]


def _make_wav(path: Path, duration_s: float = 1.0, rate: int = 16000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(b"\x00\x00" * int(rate * duration_s))


def _cleanup_user_data(user_id: str, job_ids: list[str] | None = None) -> None:
    async def _clean():
        db = get_database()
        await db["users"].delete_one({"user_id": user_id})
        await db["api_keys"].delete_many({"user_id": user_id})
        await db["webhooks"].delete_many({"user_id": user_id})
        await db["webhook_deliveries"].delete_many({"user_id": user_id})
        await db["subscriptions"].delete_many({"user_id": user_id})
        await db["user_integrations"].delete_many({"user_id": user_id})
        await db["vocabulary"].delete_many({"user_id": user_id})
        for jid in job_ids or []:
            await delete_job(jid)
            shutil.rmtree(settings.UPLOAD_DIR / jid, ignore_errors=True)

    run_async(_clean())


def test_api_keys_scopes_rate_limits_and_revocation():
    """Test X-API-Key hashed storage, shown-once token, read/write scopes, rate limit, and revocation."""
    reset_rate_limits()
    assert client.get("/api/v1/api-keys").status_code == 401

    uid_a, tok_a = _create_user_token(f"p9-keys-a-{uuid.uuid4().hex[:6]}@example.com", "Keys A")
    uid_b, tok_b = _create_user_token(f"p9-keys-b-{uuid.uuid4().hex[:6]}@example.com", "Keys B")
    try:
        # Empty name rejected (422)
        bad = client.post(
            "/api/v1/api-keys",
            json={"name": "   ", "scopes": ["read"]},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert bad.status_code == 422

        # Create read-only key with tight rate limit = 2/min
        created = client.post(
            "/api/v1/api-keys",
            json={"name": "Read Only Reader", "scopes": ["read"], "rate_limit_per_min": 2},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert created.status_code == 201, created.text
        c_data = created.json()
        raw_key = c_data["raw_key"]
        key_id = c_data["api_key"]["key_id"]
        assert raw_key.startswith("etk_")

        # Listing never reveals raw_key or hash
        listed = client.get("/api/v1/api-keys", headers={"Authorization": f"Bearer {tok_a}"})
        assert listed.status_code == 200
        assert len(listed.json()["api_keys"]) == 1
        assert "raw_key" not in listed.text
        assert "key_hash" not in listed.text

        # GET /jobs succeeds with X-API-Key
        r_read = client.get("/api/v1/jobs", headers={"X-API-Key": raw_key})
        assert r_read.status_code == 200

        # POST /vocabulary with read-only key is rejected with 403 write-scope error
        r_write_denied = client.post(
            "/api/v1/vocabulary",
            json={"term": "Kubernetes", "category": "Tech"},
            headers={"X-API-Key": raw_key},
        )
        assert r_write_denied.status_code == 403

        # 3rd call hits 2/min per-key limit -> 429
        r_limited = client.get("/api/v1/jobs", headers={"X-API-Key": raw_key})
        assert r_limited.status_code == 429

        # Other user cannot revoke user A's key
        r_other = client.delete(f"/api/v1/api-keys/{key_id}", headers={"Authorization": f"Bearer {tok_b}"})
        assert r_other.status_code == 404

        # Owner revokes -> subsequent use on protected endpoint returns 401
        r_rev = client.delete(f"/api/v1/api-keys/{key_id}", headers={"Authorization": f"Bearer {tok_a}"})
        assert r_rev.status_code == 200
        reset_rate_limits()
        assert client.get("/api/v1/vocabulary", headers={"X-API-Key": raw_key}).status_code == 401
        assert client.get("/api/v1/jobs", headers={"X-API-Key": raw_key}).json()["jobs"] == []
    finally:
        _cleanup_user_data(uid_a)
        _cleanup_user_data(uid_b)


def test_webhooks_hmac_ssrf_and_delivery_log(monkeypatch):
    """Test webhook SSRF blocking, HMAC-SHA256 signing, test delivery log, and ownership."""
    reset_rate_limits()
    uid_a, tok_a = _create_user_token(f"p9-hook-a-{uuid.uuid4().hex[:6]}@example.com", "Hook A")
    uid_b, tok_b = _create_user_token(f"p9-hook-b-{uuid.uuid4().hex[:6]}@example.com", "Hook B")
    try:
        # SSRF internal/localhost URL rejected
        bad = client.post(
            "/api/v1/webhooks",
            json={"url": "http://127.0.0.1:9000/hook", "events": ["job.completed"]},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert bad.status_code == 400

        # Mock DNS check to allow external test URL reliably offline
        monkeypatch.setattr("app.api.v1.routes.validate_safe_remote_url", lambda _url: ["93.184.216.34"])
        monkeypatch.setattr("app.services.webhooks.validate_safe_remote_url", lambda _url: ["93.184.216.34"])

        created = client.post(
            "/api/v1/webhooks",
            json={"url": "https://hooks.example.org/echotag", "events": ["job.completed", "job.failed"]},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert created.status_code == 201, created.text
        w_data = created.json()
        hook_id = w_data["webhook"]["webhook_id"]
        secret = w_data["signing_secret"]
        assert secret.startswith("whsec_")

        # Listed webhook does not leak raw secret
        listed = client.get("/api/v1/webhooks", headers={"Authorization": f"Bearer {tok_a}"})
        assert listed.status_code == 200
        assert secret not in listed.text

        # Other user gets 404 (uniform non-enumeration per S2) on deliveries & test
        assert (
            client.get(f"/api/v1/webhooks/{hook_id}/deliveries", headers={"Authorization": f"Bearer {tok_b}"}).status_code
            == 404
        )

        # Capture outbound POST to verify HMAC-SHA256 signature header
        captured = {}

        async def fake_post(self, url, content=b"", headers=None, **_kwargs):
            captured["url"] = url
            captured["body"] = content
            captured["headers"] = headers or {}
            return httpx.Response(200, text="accepted", request=httpx.Request("POST", url))

        monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

        test_resp = client.post(f"/api/v1/webhooks/{hook_id}/test", headers={"Authorization": f"Bearer {tok_a}"})
        assert test_resp.status_code == 200, test_resp.text
        d_item = test_resp.json()
        assert d_item["status"] == "delivered"
        assert d_item["http_status"] == 200

        expected_sig = compute_webhook_signature(secret, captured["body"])
        assert captured["headers"].get("X-EchoTag-Signature") == expected_sig
        assert captured["headers"].get("X-EchoTag-Event") == "job.completed"

        logs = client.get(f"/api/v1/webhooks/{hook_id}/deliveries", headers={"Authorization": f"Bearer {tok_a}"})
        assert logs.status_code == 200
        assert len(logs.json()["deliveries"]) >= 1
    finally:
        _cleanup_user_data(uid_a)
        _cleanup_user_data(uid_b)


def test_rss_subscriptions_dedupe_caps_and_watch_dir(tmp_path: Path, monkeypatch):
    """Test feedparser RSS parsing, guid+SHA-256 dedupe, feed cap, Check now, and WATCH_DIR."""
    reset_rate_limits()
    uid_a, tok_a = _create_user_token(f"p9-rss-a-{uuid.uuid4().hex[:6]}@example.com", "RSS A")
    created_jobs: list[str] = []
    try:
        sample_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
          <channel>
            <title>Distributed Systems Weekly</title>
            <item>
              <title>Ep 1: Raft Consensus</title>
              <guid>ep-001</guid>
              <itunes:duration>12:30</itunes:duration>
              <enclosure url="https://cdn.example.org/ep1.wav" length="64000" type="audio/wav"/>
            </item>
            <item>
              <title>Ep 2: Paxos Notes</title>
              <guid>ep-002</guid>
              <itunes:duration>08:15</itunes:duration>
              <enclosure url="https://cdn.example.org/ep2.wav" length="64000" type="audio/wav"/>
            </item>
          </channel>
        </rss>"""

        title, eps = parse_rss_episodes(sample_xml)
        assert title == "Distributed Systems Weekly"
        assert len(eps) == 2
        assert eps[0]["duration_s"] == 750

        # SSRF blocked on localhost RSS feed
        bad_rss = client.post(
            "/api/v1/subscriptions",
            json={"feed_url": "http://localhost/feed.xml"},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert bad_rss.status_code == 400

        monkeypatch.setattr("app.api.v1.routes.validate_safe_remote_url", lambda _u: ["93.184.216.34"])
        monkeypatch.setattr("app.services.rss_feeds.validate_safe_remote_url", lambda _u: ["93.184.216.34"])

        # Cap to 1 feed per user to test 429 enforcement
        monkeypatch.setattr(settings, "RSS_MAX_FEEDS_PER_USER", 1)
        sub1 = client.post(
            "/api/v1/subscriptions",
            json={"feed_url": "https://cdn.example.org/feed.xml", "output_lens": "podcast"},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert sub1.status_code == 201, sub1.text
        sub_id = sub1.json()["sub_id"]

        sub2 = client.post(
            "/api/v1/subscriptions",
            json={"feed_url": "https://cdn.example.org/other.xml"},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert sub2.status_code == 429

        # Mock download bytes (tiny valid WAV) and episode cap = 1
        wav_path = tmp_path / "ep.wav"
        _make_wav(wav_path, duration_s=1.0)
        wav_bytes = wav_path.read_bytes()
        monkeypatch.setattr(settings, "RSS_MAX_EPISODES_PER_POLL", 1)

        async def fake_fetch(url: str, max_bytes: int, timeout_s: float = 20.0) -> bytes:
            return wav_bytes

        monkeypatch.setattr("app.services.rss_feeds._fetch_ssrf_safe_bytes", fake_fetch)

        res1 = run_async(check_rss_subscription(sub_id, feed_xml_override=sample_xml, enqueue_jobs=False))
        assert len(res1["ingested"]) == 1
        created_jobs.append(res1["ingested"][0]["job_id"])

        # Second poll picks up Ep 2 and skips Ep 1 due to guid+sha256 dedupe
        res2 = run_async(check_rss_subscription(sub_id, feed_xml_override=sample_xml, enqueue_jobs=False))
        assert len(res2["ingested"]) == 1
        assert res2["skipped"] == 1
        created_jobs.append(res2["ingested"][0]["job_id"])

        # WATCH_DIR off by default
        monkeypatch.setattr(settings, "WATCH_DIR", "")
        off_res = run_async(poll_watch_directory(default_user_id=uid_a))
        assert off_res["enabled"] is False

        # Enable WATCH_DIR on tmp_path/watch -> ingests once & skips duplicates by SHA-256
        watch_folder = tmp_path / "watch"
        _make_wav(watch_folder / "drop_me.wav", duration_s=1.0)
        monkeypatch.setattr(settings, "WATCH_DIR", str(watch_folder))
        monkeypatch.setattr("app.services.rss_feeds._enqueue_job_async", lambda *a, **kw: None)

        w1 = run_async(poll_watch_directory(default_user_id=uid_a))
        assert w1["enabled"] is True
        assert len(w1["ingested"]) == 1
        created_jobs.append(w1["ingested"][0]["job_id"])

        w2 = run_async(poll_watch_directory(default_user_id=uid_a))
        assert len(w2["ingested"]) == 0
    finally:
        async def _clean_watch():
            db = get_database()
            sha = hashlib.sha256((tmp_path / "watch" / "drop_me.wav").read_bytes()).hexdigest() if (tmp_path / "watch" / "drop_me.wav").exists() else None
            if sha:
                await db["watch_ingested"].delete_one({"sha256": sha})

        run_async(_clean_watch())
        _cleanup_user_data(uid_a, created_jobs)


def test_pii_redaction_preserves_original_and_redacts_exports_and_share():
    """Verify PII redaction on results/share/exports masks emails, phones, and people while preserving DB."""
    reset_rate_limits()
    uid_a, tok_a = _create_user_token(f"p9-pii-a-{uuid.uuid4().hex[:6]}@example.com", "PII Owner")
    hdr_a = {"Authorization": f"Bearer {tok_a}"}
    job_id = str(uuid.uuid4())
    try:
        sentences = [
            {
                "start": 0.0,
                "end": 12.0,
                "speaker": "Alice Smith",
                "text": "My name is Alice Smith and please email alice@example.com or call +1-415-555-0199.",
            },
            {
                "start": 12.0,
                "end": 22.0,
                "speaker": "Speaker 2",
                "text": "Dr. Robert Chen confirmed the Q4 milestone.",
            },
        ]
        chapters = [
            {
                "chapter_id": "ch-0",
                "title": "Contact Alice Smith",
                "summary": "Reach out via alice@example.com or +1-415-555-0199.",
                "start": 0.0,
                "end": 22.0,
                "sentence_indices": [0, 1],
            }
        ]
        job_id = run_async(create_job("pii_call.wav", "pii_call.wav", file_hash="hash_pii", user_id=uid_a))
        run_async(update_job_transcript(job_id, sentences))
        run_async(
            update_job_results(
                job_id,
                chapters=chapters,
                filler_timestamps=[],
                dead_air_timestamps=[],
                summary="Summary mentioning alice@example.com and Dr. Robert Chen.",
                action_items=[{"id": "a1", "task": "Email alice@example.com", "owner": "Alice Smith", "done": False}],
                lens="overview",
            )
        )
        run_async(update_job_status(job_id, "done"))
        share_tok = run_async(create_share_token(job_id))

        # 1. Redacted API result masks PII and includes counts
        r_res = client.get(f"/api/v1/results/{job_id}?redact=true", headers=hdr_a)
        assert r_res.status_code == 200
        body = r_res.json()
        assert "[REDACTED_EMAIL]" in body["transcript"][0]["text"]
        assert "[REDACTED_PHONE]" in body["transcript"][0]["text"]
        assert "alice@example.com" not in body["summary"]
        assert body["pii_redaction"]["counts"]["email"] >= 1
        assert body["pii_redaction"]["counts"]["phone"] >= 1
        assert body["pii_redaction"]["counts"]["person"] >= 1

        # 2. Shared link ?redact=true masks PII
        r_share = client.get(f"/api/v1/shared/{share_tok}?redact=true")
        assert r_share.status_code == 200
        assert "alice@example.com" not in str(r_share.json()["transcript"])

        # 3. Exports ?redact=true mask PII and set X-PII-Redacted-Count header
        r_txt = client.get(f"/api/v1/export/{job_id}/txt?redact=true", headers=hdr_a)
        assert r_txt.status_code == 200
        assert "[REDACTED_EMAIL]" in r_txt.text
        assert int(r_txt.headers.get("X-PII-Redacted-Count", "0")) >= 3

        r_md = client.get(f"/api/v1/export/{job_id}/md?redact=true", headers=hdr_a)
        assert r_md.status_code == 200
        assert "alice@example.com" not in r_md.text

        # 4. Stored MongoDB job remains untouched!
        raw_db_job = run_async(get_job(job_id))
        assert raw_db_job is not None
        assert "alice@example.com" in raw_db_job["transcript"][0]["text"]
        assert raw_db_job["transcript"][0]["speaker"] == "Alice Smith"
    finally:
        _cleanup_user_data(uid_a, [job_id])


def test_integrations_secrets_never_leaked_and_mocked_dispatch(monkeypatch):
    """Test SMTP email digest, Slack webhook, Notion block export, secret masking, and auth."""
    reset_rate_limits()
    uid_a, tok_a = _create_user_token(f"p9-int-a-{uuid.uuid4().hex[:6]}@example.com", "Integ A")
    uid_b, tok_b = _create_user_token(f"p9-int-b-{uuid.uuid4().hex[:6]}@example.com", "Integ B")
    job_id = str(uuid.uuid4())
    try:
        # Unauthenticated rejected
        assert client.get("/api/v1/integrations").status_code == 401

        # SSRF blocked Slack URL
        bad_slack = client.put(
            "/api/v1/integrations",
            json={"slack_webhook_url": "http://127.0.0.1:8080/services/abc"},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert bad_slack.status_code == 400

        monkeypatch.setattr("app.api.v1.routes.validate_safe_remote_url", lambda _u: ["54.230.1.1"])
        monkeypatch.setattr("app.services.integrations.validate_safe_remote_url", lambda _u: ["54.230.1.1"])

        secret_slack = "https://hooks.slack.com/services/T000/B000/SECRETTOKEN99"
        secret_notion = "secret_notion_1234567890_XYZ"
        up = client.put(
            "/api/v1/integrations",
            json={
                "email_enabled": True,
                "email_to": "digest@example.com",
                "slack_enabled": True,
                "slack_webhook_url": secret_slack,
                "notion_enabled": True,
                "notion_parent_page_id": "page-abc-123",
                "notion_token": secret_notion,
            },
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert up.status_code == 200, up.text
        up_json = up.json()
        assert up_json["has_slack_webhook"] is True
        assert up_json["has_notion_token"] is True
        assert secret_slack not in up.text
        assert secret_notion not in up.text

        # GET /integrations never leaks raw secrets
        get_cfg = client.get("/api/v1/integrations", headers={"Authorization": f"Bearer {tok_a}"})
        assert get_cfg.status_code == 200
        assert secret_slack not in get_cfg.text
        assert secret_notion not in get_cfg.text

        # Notion block conversion test
        blocks = markdown_to_notion_blocks("# Title\n## Agenda\n- [x] Ship Phase 9\n- Review notes\n> Quote")
        assert [b["type"] for b in blocks] == ["heading_1", "heading_2", "to_do", "bulleted_list_item", "quote"]
        assert blocks[2]["to_do"]["checked"] is True

        # Seed finished job for owner dispatch tests
        job_id = run_async(create_job("sync.wav", "sync.wav", file_hash="hash_int", user_id=uid_a))
        run_async(update_job_transcript(job_id, [{"start": 0.0, "end": 5.0, "text": "Sync complete.", "speaker": "Host"}]))
        run_async(
            update_job_results(
                job_id,
                chapters=[{"chapter_id": "ch-0", "title": "Intro", "summary": "All green", "start": 0.0, "end": 5.0}],
                filler_timestamps=[],
                dead_air_timestamps=[],
                summary="Sync call summary.",
                action_items=[{"id": "a1", "task": "Publish notes", "owner": "Host", "done": False}],
            )
        )
        run_async(update_job_status(job_id, "done"))

        # User B receives 404 when attempting to export User A's job
        assert (
            client.post(f"/api/v1/jobs/{job_id}/integrations/slack", headers={"Authorization": f"Bearer {tok_b}"}).status_code
            == 404
        )

        # Mock outbound HTTP & SMTP
        async def fake_post(self, url, json=None, headers=None, **_kw):
            if "api.notion.com" in url:
                return httpx.Response(
                    200,
                    json={"id": "notion-page-99", "url": "https://notion.so/notion-page-99"},
                    request=httpx.Request("POST", url),
                )
            return httpx.Response(200, text="ok", request=httpx.Request("POST", url))

        monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

        r_slack = client.post(f"/api/v1/jobs/{job_id}/integrations/slack", headers={"Authorization": f"Bearer {tok_a}"})
        assert r_slack.status_code == 200
        assert r_slack.json()["status"] == "sent"

        r_notion = client.post(f"/api/v1/jobs/{job_id}/integrations/notion", headers={"Authorization": f"Bearer {tok_a}"})
        assert r_notion.status_code == 200
        assert r_notion.json()["notion_page_id"] == "notion-page-99"
        assert r_notion.json()["blocks_count"] >= 4

        sent_mails = []

        class FakeSMTP:
            def __init__(self, host, port, timeout=15):
                self.host = host
                self.port = port

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def starttls(self):
                return None

            def login(self, user, pwd):
                return None

            def send_message(self, msg):
                sent_mails.append(msg)

        monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.org")
        monkeypatch.setattr(settings, "SMTP_FROM", "noreply@echotag.ai")
        monkeypatch.setattr("app.services.integrations.smtplib.SMTP", FakeSMTP)

        r_email = client.post("/api/v1/integrations/test/email", headers={"Authorization": f"Bearer {tok_a}"})
        assert r_email.status_code == 200
        assert len(sent_mails) == 1
        assert sent_mails[0]["To"] == "digest@example.com"
    finally:
        _cleanup_user_data(uid_a, [job_id])
        _cleanup_user_data(uid_b)
