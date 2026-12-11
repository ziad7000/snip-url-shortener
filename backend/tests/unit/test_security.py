from __future__ import annotations

from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import Settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)


def test_password_hashing_roundtrip() -> None:
    hashed = hash_password("correct-horse-battery")
    assert hashed != "correct-horse-battery"
    assert hashed.startswith("$argon2")
    assert verify_password("correct-horse-battery", hashed) is True
    assert verify_password("wrong-password", hashed) is False
    assert verify_password("anything", "not-a-valid-hash") is False


def test_jwt_create_and_decode_roundtrip() -> None:
    settings = Settings(
        jwt_secret="unit-test-secret-key-at-least-32-bytes-long", jwt_expire_minutes=15
    )
    token, expires_in = create_access_token(user_id=42, email="dev@example.org", settings=settings)
    assert expires_in == 900
    payload = decode_access_token(token, settings)
    assert payload["sub"] == "42"
    assert payload["email"] == "dev@example.org"
    assert payload["type"] == "access"


def test_jwt_rejects_expired_token() -> None:
    settings = Settings(
        jwt_secret="unit-test-secret-key-at-least-32-bytes-long", jwt_expire_minutes=15
    )
    past = datetime.now(UTC) - timedelta(minutes=20)
    token, _ = create_access_token(user_id=1, email="old@example.org", settings=settings, now=past)
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(token, settings)


def test_jwt_rejects_wrong_secret() -> None:
    s1 = Settings(jwt_secret="secret-one-at-least-32-bytes-long-abc")
    s2 = Settings(jwt_secret="secret-two-at-least-32-bytes-long-xyz")
    token, _ = create_access_token(user_id=1, email="a@example.org", settings=s1)
    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(token, s2)
