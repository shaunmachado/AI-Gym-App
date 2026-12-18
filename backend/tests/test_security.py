from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.auth import security
from app.config import get_settings


def test_password_hash_round_trip():
    hashed = security.hash_password("Sup3rSecret!")
    assert hashed != "Sup3rSecret!"
    assert hashed.startswith("$argon2id$")
    assert security.verify_password("Sup3rSecret!", hashed)
    assert not security.verify_password("wrong-password1", hashed)


def test_verify_password_without_user_returns_false():
    assert security.verify_password("anything1", None) is False


def test_access_token_round_trip():
    token, expires_in = security.create_access_token(42)
    assert security.decode_access_token(token) == 42
    assert expires_in == get_settings().access_token_expire_minutes * 60


def test_expired_access_token_is_rejected():
    token, _ = security.create_access_token(1, now=datetime.now(UTC) - timedelta(days=1))
    with pytest.raises(security.InvalidTokenError):
        security.decode_access_token(token)


def test_token_signed_with_other_key_is_rejected():
    forged = jwt.encode(
        {"sub": "1", "type": "access", "iat": datetime.now(UTC), "exp": datetime.now(UTC) + timedelta(minutes=5)},
        "some-other-secret-key-that-is-long-enough",
        algorithm="HS256",
    )
    with pytest.raises(security.InvalidTokenError):
        security.decode_access_token(forged)


def test_non_access_token_type_is_rejected():
    settings = get_settings()
    token = jwt.encode(
        {"sub": "1", "type": "refresh", "iat": datetime.now(UTC), "exp": datetime.now(UTC) + timedelta(minutes=5)},
        settings.jwt_secret_key.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )
    with pytest.raises(security.InvalidTokenError):
        security.decode_access_token(token)


def test_refresh_tokens_are_random_and_hashed():
    first, second = security.generate_refresh_token(), security.generate_refresh_token()
    assert first != second
    assert len(security.hash_refresh_token(first)) == 64
    assert security.hash_refresh_token(first) != first
