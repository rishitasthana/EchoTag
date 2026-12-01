"""
EchoTag — Phase 2 tests: Pipeline options, action items persistence,
editable title, AI Smart Tags extraction, and public share links.
"""
import asyncio
import uuid

from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import (
    create_job,
    delete_job,
    get_job,
)
from app.models.user import create_user
from fastapi.testclient import TestClient
from pipeline.summarization import extract_tags
from pipeline.transcription import get_whisper_model

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_whisper_model_caching_per_size():
    """get_whisper_model returns the same cached instance for a given size."""
    # Test with tiny model or small
    m1 = get_whisper_model("small")
    m2 = get_whisper_model("small")
    assert m1 is m2


def test_extract_smart_tags():
    """extract_tags returns 3-5 relevant domain tags from text."""
    sample_text = (
        "In this lecture on artificial intelligence and neural networks, we will discuss "
        "distributed system architecture, latency optimization, and product deployment at scale."
    )
    tags = extract_tags(sample_text)
    assert isinstance(tags, list)
    assert 2 <= len(tags) <= 5
    assert "Artificial Intelligence" in tags or "Systems" in tags


def _owner_headers_sync_helper():
    async def _mk():
        email = f"p2_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(email=email, password_hash=hash_password("Pass1234!"), name="Phase 2 Tester")
        tok = create_access_token({"sub": user["user_id"], "email": email})
        return user["user_id"], {"Authorization": f"Bearer {tok}"}
    return _mk


def test_update_action_item_endpoint():
    """PUT /api/v1/jobs/{id}/action-items/{idx} updates action item completion (owner auth)."""
    async def _test():
        uid, headers = await _owner_headers_sync_helper()()
        job_id = await create_job(filename="action_items_test.mp3", user_id=uid)
        try:
            assert client.put(f"/api/v1/jobs/{job_id}/action-items/0", json={"done": True}).status_code == 401
            res = client.put(
                f"/api/v1/jobs/{job_id}/action-items/0",
                headers=headers,
                json={"done": True},
            )
            assert res.status_code == 200
            items = res.json()["action_items"]
            assert len(items) >= 1
            assert items[0]["completed"] is True

            res2 = client.put(
                f"/api/v1/jobs/{job_id}/action-items/0",
                headers=headers,
                json={"done": False},
            )
            assert res2.status_code == 200
            assert res2.json()["action_items"][0]["completed"] is False
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_update_title_endpoint():
    """PUT /api/v1/jobs/{id}/title updates the title (owner auth)."""
    async def _test():
        uid, headers = await _owner_headers_sync_helper()()
        job_id = await create_job(filename="title_test.mp3", user_id=uid)
        try:
            res = client.put(
                f"/api/v1/jobs/{job_id}/title",
                headers=headers,
                json={"title": "Custom Executive Briefing"},
            )
            assert res.status_code == 200
            assert res.json()["title"] == "Custom Executive Briefing"

            job = await get_job(job_id)
            assert job["title"] == "Custom Executive Briefing"

            bad = client.put(
                f"/api/v1/jobs/{job_id}/title",
                headers=headers,
                json={"title": "   "},
            )
            assert bad.status_code == 422
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_share_token_and_public_view():
    """POST /api/v1/jobs/{id}/share (owner auth) and GET /api/v1/shared/{token}."""
    async def _test():
        uid, headers = await _owner_headers_sync_helper()()
        job_id = await create_job(filename="share_test.mp3", user_id=uid)
        try:
            assert client.post(f"/api/v1/jobs/{job_id}/share").status_code == 401
            share_res = client.post(f"/api/v1/jobs/{job_id}/share", headers=headers)
            assert share_res.status_code == 200
            token = share_res.json()["share_token"]
            assert token is not None

            pub_res = client.get(f"/api/v1/shared/{token}")
            assert pub_res.status_code == 200
            data = pub_res.json()
            assert data["job_id"] == job_id
            assert data["filename"] == "share_test.mp3"

            bad_res = client.get("/api/v1/shared/nonexistent_token_123")
            assert bad_res.status_code == 404
        finally:
            await delete_job(job_id)

    run_async(_test())
