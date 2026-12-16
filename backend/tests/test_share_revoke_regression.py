"""
Regression test for VERIFY-API-SHARE-REVOKE:
Ensure DELETE /api/v1/jobs/{job_id}/share enforces auth + ownership and revokes the share link.
"""
import asyncio
import shutil
import uuid

from app.core.config import settings
from app.core.database import get_database
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.job import create_job, delete_job, update_job_status
from app.models.user import create_user
from fastapi.testclient import TestClient

client = TestClient(app)


def run_async(coro):
    return asyncio.run(coro)


def test_share_link_revocation_lifecycle():
    async def _setup():
        u_a = await create_user(
            email=f"sh_a_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Share A",
        )
        u_b = await create_user(
            email=f"sh_b_{uuid.uuid4().hex[:8]}@echotag.ai",
            password_hash=hash_password("Pass1234!"),
            name="Share B",
        )
        jid = await create_job("share_rev.wav", "original.wav", user_id=u_a["user_id"], title="Shared Briefing")
        await update_job_status(jid, "done")
        return u_a, u_b, jid

    u_a, u_b, jid = run_async(_setup())
    hdr_a = {"Authorization": f"Bearer {create_access_token({'sub': u_a['user_id'], 'email': u_a['email']})}"}
    hdr_b = {"Authorization": f"Bearer {create_access_token({'sub': u_b['user_id'], 'email': u_b['email']})}"}

    try:
        r_sh = client.post(f"/api/v1/jobs/{jid}/share", headers=hdr_a)
        assert r_sh.status_code == 200
        tok = r_sh.json()["share_token"]
        assert client.get(f"/api/v1/shared/{tok}").status_code == 200

        # Auth & ownership enforcement on revoke
        assert client.delete(f"/api/v1/jobs/{jid}/share").status_code == 401
        assert client.delete(f"/api/v1/jobs/{jid}/share", headers=hdr_b).status_code == 404
        assert client.delete("/api/v1/jobs/nonexistent-id/share", headers=hdr_a).status_code == 404

        # Owner revoke -> 200 and old share token invalidated (404)
        r_del = client.delete(f"/api/v1/jobs/{jid}/share", headers=hdr_a)
        assert r_del.status_code in (200, 204)
        assert client.get(f"/api/v1/shared/{tok}").status_code == 404
        assert client.get(f"/api/v1/shared/{tok}/audio").status_code == 404
    finally:
        async def _clean():
            await delete_job(jid)
            shutil.rmtree(settings.UPLOAD_DIR / jid, ignore_errors=True)
            db = get_database()
            await db["users"].delete_many({"user_id": {"$in": [u_a["user_id"], u_b["user_id"]]}})

        run_async(_clean())
