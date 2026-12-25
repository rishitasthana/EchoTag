"""Google sign-in: token checks, account creation and linking, 2FA protection and the off switch."""
from __future__ import annotations

import os
import time
import uuid
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

os.environ.setdefault("MONGO_URI", "mongodb://localhost:27017")
os.environ.setdefault("MONGO_DB_NAME", "echotag")

from app.core import google_auth
from app.core.config import settings
from app.core.rate_limit import _buckets
from app.main import app

CLIENT_ID = "test-client.apps.googleusercontent.com"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
URL = "/api/v1/auth/google"


def _email() -> str:
    return f"google_{uuid.uuid4().hex[:8]}@echotag.test"


def _token(address: str, key=KEY, **overrides) -> str:
    now = int(time.time())
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": "1234567890",
        "email": address,
        "email_verified": True,
        "name": "Test Person",
        "iat": now,
        "exp": now + 3600,
        **overrides,
    }
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test"})


@pytest.fixture
def client(monkeypatch):
    _buckets.clear()
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", CLIENT_ID)
    monkeypatch.setattr(settings, "AUTH_RATE_LIMIT_PER_MIN", 100)
    monkeypatch.setattr(
        google_auth._jwks_client,
        "get_signing_key_from_jwt",
        lambda _token: SimpleNamespace(key=KEY.public_key()),
    )
    with TestClient(app) as test_client:
        yield test_client


def test_first_sign_in_creates_account_and_second_reuses_it(client):
    email = _email()
    first = client.post(URL, json={"id_token": _token(email)})
    assert first.status_code == 200, first.text
    user = first.json()["user"]
    assert user["email"] == email
    assert user["name"] == "Test Person"

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {first.json()['access_token']}"})
    assert me.status_code == 200

    second = client.post(URL, json={"id_token": _token(email.upper())})
    assert second.json()["user"]["user_id"] == user["user_id"]


def test_signs_in_to_existing_password_account(client):
    email = _email()
    password = "ValidStrongPass#2026"
    created = client.post("/api/v1/auth/signup", json={"name": "Pat", "email": email, "password": password}).json()
    res = client.post(URL, json={"id_token": _token(email)})
    assert res.json()["user"]["user_id"] == created["user"]["user_id"]
    assert client.post("/api/v1/auth/login", json={"email": email, "password": password}).status_code == 200


@pytest.mark.parametrize(
    "overrides",
    [
        {"aud": "someone-else.apps.googleusercontent.com"},
        {"iss": "https://evil.example"},
        {"exp": int(time.time()) - 3600},
        {"email_verified": False},
        {"email_verified": "true"},
        {"email": None},
    ],
)
def test_rejects_bad_claims(client, overrides):
    assert client.post(URL, json={"id_token": _token(_email(), **overrides)}).status_code == 401


def test_rejects_wrong_signature_and_algorithm(client):
    assert client.post(URL, json={"id_token": _token(_email(), key=OTHER_KEY)}).status_code == 401
    now = int(time.time())
    claims = {"iss": "accounts.google.com", "aud": CLIENT_ID, "sub": "1", "email": _email(), "email_verified": True,
              "iat": now, "exp": now + 3600}
    for forged in (
        jwt.encode(claims, "", algorithm="none", headers={"kid": "test"}),
        jwt.encode(claims, "a-shared-secret-that-is-long-enough-1234", algorithm="HS256", headers={"kid": "test"}),
    ):
        assert client.post(URL, json={"id_token": forged}).status_code == 401


def test_garbage_token_is_rejected_without_calling_google(monkeypatch):
    def no_network(*_args, **_kwargs):
        raise AssertionError("should not download keys for a malformed token")

    monkeypatch.setattr(google_auth._jwks_client, "fetch_data", no_network)
    assert google_auth.verify_google_id_token("not-a-token", CLIENT_ID) is None


def test_two_step_account_must_use_password(client, monkeypatch):
    email = _email()
    assert client.post(URL, json={"id_token": _token(email)}).status_code == 200

    import app.api.v1.auth as auth_module

    real_lookup = auth_module.get_user_by_email

    async def with_two_step(address: str):
        return {**(await real_lookup(address)), "totp_enabled": True}

    monkeypatch.setattr(settings, "ENABLE_TOTP", True)
    monkeypatch.setattr(auth_module, "get_user_by_email", with_two_step)
    res = client.post(URL, json={"id_token": _token(email)})
    assert res.status_code == 403
    assert "access_token" not in res.json()


def test_reports_when_google_is_unreachable(client, monkeypatch):
    def offline(_token):
        raise jwt.PyJWKClientConnectionError("offline")

    monkeypatch.setattr(google_auth._jwks_client, "get_signing_key_from_jwt", offline)
    assert client.post(URL, json={"id_token": _token(_email())}).status_code == 503


def test_off_when_not_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "")
    assert client.post(URL, json={"id_token": _token(_email())}).status_code == 503
