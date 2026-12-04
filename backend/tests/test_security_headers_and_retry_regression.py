"""
Regression tests for VERIFY-SEC-HEADERS-AND-RETRY-AFTER:
Ensure responses set security headers (X-Content-Type-Options, X-Frame-Options, CSP)
and 429 rate-limit responses include a numeric Retry-After header.
"""
from app.core.config import settings
from app.core.rate_limit import reset_rate_limits
from app.main import app
from fastapi.testclient import TestClient

client = TestClient(app)


def test_security_headers_present_on_health():
    res = client.get("/health")
    assert res.status_code == 200
    headers = {k.lower(): v for k, v in res.headers.items()}
    assert headers.get("x-content-type-options") == "nosniff"
    assert headers.get("x-frame-options") in ("DENY", "SAMEORIGIN")
    assert "content-security-policy" in headers


def test_rate_limit_429_includes_retry_after_header(monkeypatch):
    reset_rate_limits()
    monkeypatch.setattr(settings, "AUTH_RATE_LIMIT_PER_MIN", 2)
    try:
        for _ in range(2):
            client.post("/api/v1/auth/login", json={"email": "rl_hdr@example.com", "password": "wrong"})
        res = client.post("/api/v1/auth/login", json={"email": "rl_hdr@example.com", "password": "wrong"})
        assert res.status_code == 429
        retry_after = res.headers.get("retry-after") or res.headers.get("Retry-After")
        assert retry_after is not None and int(retry_after) >= 1
    finally:
        reset_rate_limits()
