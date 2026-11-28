"""
EchoTag — Authentication unit & API tests.
"""
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)


def test_password_hashing():
    pwd = "SecretPassword123!"
    hashed = hash_password(pwd)
    assert hashed != pwd
    assert verify_password(pwd, hashed)
    assert not verify_password("WrongPassword!", hashed)


def test_jwt_create_and_decode():
    payload = {"sub": "user-123", "email": "test@echotag.ai"}
    token = create_access_token(payload)
    assert isinstance(token, str)
    decoded = decode_access_token(token)
    assert decoded["sub"] == "user-123"
    assert decoded["email"] == "test@echotag.ai"
    assert "exp" in decoded


def test_invalid_jwt_decode():
    assert decode_access_token("invalid.token.payload") is None
