"""
Regression tests for VERIFY-RES-MONGO-FAILURE-FAST and VERIFY-RES-REDIS-THREAD-FALLBACK.
"""
import threading
import time
from unittest.mock import patch

from app.api.v1 import routes as routes_mod
from app.core.database import get_client
from app.core.security import create_access_token
from app.main import app
from fastapi.testclient import TestClient
from pymongo.errors import ServerSelectionTimeoutError

client = TestClient(app)


def test_mongo_client_uses_fast_timeout_and_returns_503_on_outage():
    """Motor client uses <=3000ms serverSelectionTimeoutMS and PyMongoError returns HTTP 503 quickly."""
    mc = get_client()
    timeout_ms = mc.options.pool_options.connect_timeout * 1000 if mc.options.pool_options else None
    assert timeout_ms is not None and timeout_ms <= 3000.0, f"connect_timeout too high: {timeout_ms}ms"

    tok = create_access_token({"sub": "mongo-outage-user"})
    with patch("app.api.v1.auth.get_user_by_id", side_effect=ServerSelectionTimeoutError("mongo down")):
        t0 = time.perf_counter()
        res = client.get("/api/v1/jobs", headers={"Authorization": f"Bearer {tok}"})
        elapsed = time.perf_counter() - t0
        assert res.status_code == 503
        assert elapsed < 2.0


def test_redis_down_falls_back_to_background_thread_immediately():
    """When Redis is unreachable, _dispatch_task immediately starts background thread fallback (<2s)."""
    ran = threading.Event()

    def _fake_process(jid: str):
        assert jid == "redis-down-job"
        ran.set()

    with (
        patch("app.api.v1.routes.process_audio_task", side_effect=_fake_process),
        patch("redis.Redis.from_url", side_effect=ConnectionError("redis stopped")),
    ):
        t0 = time.perf_counter()
        routes_mod._dispatch_task("redis-down-job")
        elapsed = time.perf_counter() - t0
        assert elapsed < 2.0
        assert ran.wait(timeout=3.0)
