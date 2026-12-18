import pytest
from pydantic import ValidationError

from app.config import Settings

SECRET = "x" * 40


def test_cors_origins_accept_comma_separated_env_value(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173, https://gym.example.com")
    assert Settings(jwt_secret_key=SECRET).cors_origins == ["http://localhost:5173", "https://gym.example.com"]


def test_short_jwt_secret_is_rejected():
    with pytest.raises(ValidationError):
        Settings(jwt_secret_key="too-short")
