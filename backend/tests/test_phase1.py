"""
EchoTag — Phase 1 tests: Privacy isolation, greeting profile update,
progress persistence, and orphan migration.
"""
import asyncio
import uuid

from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import create_job, delete_job, get_job
from app.models.user import create_user
from fastapi.testclient import TestClient
from scripts.assign_orphan_recordings import assign_orphan_recordings

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_signed_out_jobs_list_returns_zero():
    """Unauthenticated visitors must receive an empty jobs list (0 recordings)."""
    response = client.get("/api/v1/jobs")
    assert response.status_code == 200
    data = response.json()
    assert "jobs" in data
    assert data["jobs"] == []


def test_signed_in_jobs_isolation():
    """Authenticated user only sees recordings that belong to them."""
    async def _test():
        unique_email = f"phase1_tester_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(
            email=unique_email,
            password_hash=hash_password("TestPassword123!"),
            name="Phase 1 Tester",
        )
        user_id = user["user_id"]
        token = create_access_token({"sub": user_id, "email": unique_email})

        # Create a job for this user
        job_id = await create_job(filename="tester_meeting.mp3", user_id=user_id)

        try:
            response = client.get(
                "/api/v1/jobs",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert response.status_code == 200
            jobs = response.json()["jobs"]
            job_ids = [j["job_id"] for j in jobs]
            assert job_id in job_ids
            for j in jobs:
                assert j["user_id"] == user_id
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_update_profile_name():
    """PUT /api/v1/auth/me updates the user's name."""
    async def _test():
        unique_email = f"update_name_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(
            email=unique_email,
            password_hash=hash_password("TestPassword123!"),
            name="Initial Name",
        )
        token = create_access_token({"sub": user["user_id"], "email": user["email"]})

        res = client.put(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
            json={"name": "Updated Studio Host"},
        )
        assert res.status_code == 200
        assert res.json()["name"] == "Updated Studio Host"

        # Verify empty name fails
        bad_res = client.put(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
            json={"name": "   "},
        )
        assert bad_res.status_code == 422

    run_async(_test())


def test_update_job_progress():
    """PUT /api/v1/jobs/{id}/progress saves playback position (requires owner auth)."""
    async def _test():
        unique_email = f"progress_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(
            email=unique_email,
            password_hash=hash_password("TestPassword123!"),
            name="Progress Tester",
        )
        token = create_access_token({"sub": user["user_id"], "email": unique_email})
        headers = {"Authorization": f"Bearer {token}"}
        job_id = await create_job(filename="progress_test.mp3", user_id=user["user_id"])
        try:
            assert client.put(f"/api/v1/jobs/{job_id}/progress", json={"position": 10.0}).status_code == 401
            res = client.put(
                f"/api/v1/jobs/{job_id}/progress",
                headers=headers,
                json={"position": 128.45},
            )
            assert res.status_code == 200
            assert res.json()["playback_position"] == 128.45

            job = await get_job(job_id)
            assert job["playback_position"] == 128.45
        finally:
            await delete_job(job_id)

    run_async(_test())


def test_assign_orphan_recordings_script():
    """assign_orphan_recordings assigns unowned jobs to target user."""
    async def _test():
        unique_email = f"orphan_{uuid.uuid4().hex[:8]}@echotag.ai"
        user = await create_user(
            email=unique_email,
            password_hash=hash_password("TestPassword123!"),
            name="Orphan Target",
        )
        user_id = user["user_id"]

        # Create an orphan job with user_id = None
        orphan_id = await create_job(filename="unclaimed_audio.mp3", user_id=None)
        try:
            modified = await assign_orphan_recordings(unique_email)
            assert modified >= 1

            updated_job = await get_job(orphan_id)
            assert updated_job["user_id"] == user_id
        finally:
            await delete_job(orphan_id)

    run_async(_test())
