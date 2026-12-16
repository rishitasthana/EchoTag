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


DEFAULT_INSECURE_JWT_SECRETS = {
    "",
    "changeme",
    "secret",
    "dev-secret",
    "echotag-super-secret-jwt-key-2026-acoustic-intelligence",
    "replace-with-strong-32-plus-byte-random-secret-in-production",
}

COMMON_PASSWORDS = {
    "password1234",
    "password12345",
    "password123456",
    "password12345678",
    "123456789012",
    "1234567890123",
    "123456123456",
    "000000000000",
    "111111111111",
    "qwerty123456",
    "qwertyuiop12",
    "letmein12345",
    "admin1234567",
    "administrator1",
    "welcome12345",
    "iloveyou1234",
    "echotag12345",
    "changeme1234",
    "football1234",
    "monkey123456",
    "dragon123456",
    "baseball1234",
    "sunshine1234",
    "princess1234",
    "trustno11234",
}


def validate_production_secrets() -> None:
    """Fail fast when running in production with a default, weak, or non-HS256 JWT config."""
    if (settings.ENVIRONMENT or "").strip().lower() != "production":
        return
    secret = (settings.JWT_SECRET or "").strip()
    if secret in DEFAULT_INSECURE_JWT_SECRETS or len(secret) < 32:
        raise RuntimeError(
            "Unsafe JWT_SECRET configured for production. Provide a unique >=32-char secret via environment."
        )
    if (settings.JWT_ALGORITHM or "").upper() != "HS256":
        raise RuntimeError("JWT_ALGORITHM must be pinned to HS256 in production.")


def validate_password_strength(password: str) -> str | None:
    """Return an error reason if password fails min-length or common-password policy, else None."""
    if not isinstance(password, str):
        return "Password must be a string."
    if not password or not password.strip():
        return "Password cannot be blank."
    if len(password) < 12:
        return "Password must be at least 12 characters long."
    if len(password) > 128:
        return "Password cannot exceed 128 characters."
    if password.strip().lower() in COMMON_PASSWORDS:
        return "Choose a less common password."
    return None


def constant_time_equals(a: str, b: str) -> bool:
    """Timing-safe string comparison helper."""
    return hmac.compare_digest((a or "").encode("utf-8"), (b or "").encode("utf-8"))


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt (cost 12)."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


_DUMMY_BCRYPT_HASH = hash_password("DummyTimingEqualizer#2026!")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its bcrypt hash with constant-time fallback on empty hash."""
    if not hashed_password:
        bcrypt.checkpw(b"timing-pad", _DUMMY_BCRYPT_HASH.encode("utf-8"))
        return False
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
    """Create a short-lived signed HS256 JWT access token with iss, aud, iat, jti, and exp."""
    to_encode = data.copy()
    now = datetime.now(UTC)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update(
        {
            "iat": int(now.timestamp()),
            "exp": int(expire.timestamp()),
            "iss": settings.JWT_ISSUER,
            "aud": settings.JWT_AUDIENCE,
            "jti": secrets.token_hex(16),
        }
    )
    return jwt.encode(to_encode, settings.JWT_SECRET, algorithm="HS256")


def decode_access_token(token: str) -> dict[str, Any] | None:
    """Decode and strictly validate an HS256 JWT access token (`iss`, `aud`, `exp`, `sub`)."""
    if not token or not isinstance(token, str):
        return None
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "HS256":
            return None
        payload = jwt.decode(
            token,
            settings.JWT_SECRET,
            algorithms=["HS256"],
            audience=settings.JWT_AUDIENCE,
            issuer=settings.JWT_ISSUER,
            options={"require": ["exp", "sub"]},
        )
        return payload
    except Exception:  # noqa: BLE001
        return None


def generate_totp_secret() -> str:
    """Generate a base32 TOTP seed via lazy-imported pyotp."""
    import pyotp

    return pyotp.random_base32()


def build_totp_uri(secret: str, email: str) -> str:
    """Build otpauth:// provisioning URI for authenticator apps."""
    import pyotp

    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=settings.TOTP_ISSUER)


def verify_totp_code(secret: str, code: str) -> bool:
    """Verify a 6-digit TOTP code with +-1 step tolerance."""
    clean = (code or "").strip().replace(" ", "")
    if not clean or not secret:
        return False
    import pyotp

    return bool(pyotp.TOTP(secret).verify(clean, valid_window=1))


def generate_recovery_codes(count: int = 6) -> list[str]:
    """Generate human-readable one-time recovery codes."""
    codes: list[str] = []
    for _ in range(count):
        raw = secrets.token_hex(4).upper()
        codes.append(f"{raw[:4]}-{raw[4:]}")
    return codes


def hash_recovery_code(code: str) -> str:
    """Normalize and SHA-256 hash a recovery code for at-rest storage."""
    normalized = (code or "").strip().upper().replace(" ", "")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()
