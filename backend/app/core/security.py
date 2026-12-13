"""
EchoTag — Security, Password Hashing, and JWT Helpers.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from app.core.config import settings


def _integration_master_key() -> bytes:
    seed = (settings.INTEGRATIONS_SECRET or settings.JWT_SECRET or "echotag-default-key").encode("utf-8")
    return hashlib.sha256(seed).digest()


def hash_api_key(raw_key: str) -> str:
    """Return deterministic SHA-256 hex digest for API key verification."""
    return hashlib.sha256((raw_key or "").encode("utf-8")).hexdigest()


def mask_secret(raw: str) -> str:
    """Return a masked display placeholder for stored secrets without leaking them."""
    val = (raw or "").strip()
    if not val:
        return ""
    if len(val) <= 6:
        return "••••"
    return f"••••{val[-4:]}"


def encrypt_secret(plaintext: str) -> str:
    """Encrypt an integration/webhook secret using HMAC-authenticated SHA-256 keystream."""
    raw = (plaintext or "").encode("utf-8")
    if not raw:
        return ""
    master = _integration_master_key()
    nonce = secrets.token_bytes(16)
    stream = bytearray()
    counter = 0
    while len(stream) < len(raw):
        block = hmac.new(master, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(block)
        counter += 1
    cipher = bytes(a ^ b for a, b in zip(raw, stream[:len(raw)], strict=False))
    tag = hmac.new(master, nonce + cipher, hashlib.sha256).digest()
    return "enc1:" + ":".join(
        base64.urlsafe_b64encode(part).decode("ascii")
        for part in (nonce, cipher, tag)
    )


def decrypt_secret(token: str) -> str:
    """Decrypt and verify an `enc1:` secret payload."""
    val = (token or "").strip()
    if not val:
        return ""
    if not val.startswith("enc1:"):
        return ""
    try:
        _, nonce_b64, cipher_b64, tag_b64 = val.split(":", 3)
        nonce = base64.urlsafe_b64decode(nonce_b64.encode("ascii"))
        cipher = base64.urlsafe_b64decode(cipher_b64.encode("ascii"))
        tag = base64.urlsafe_b64decode(tag_b64.encode("ascii"))
    except Exception:  # noqa: BLE001
        return ""

    master = _integration_master_key()
    expected_tag = hmac.new(master, nonce + cipher, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        return ""

    stream = bytearray()
    counter = 0
    while len(stream) < len(cipher):
        block = hmac.new(master, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(block)
        counter += 1
    plain = bytes(a ^ b for a, b in zip(cipher, stream[:len(cipher)], strict=False))
    return plain.decode("utf-8", errors="ignore")


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its bcrypt hash."""
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception:  # noqa: BLE001
        return False


def create_access_token(
    data: dict[str, Any],
    expires_delta: timedelta | None = None,
) -> str:
    """Create a signed JWT access token."""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(UTC) + expires_delta
    else:
        expire = datetime.now(UTC) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any] | None:
    """Decode and validate a JWT access token."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        return payload
    except Exception:  # noqa: BLE001
        return None
