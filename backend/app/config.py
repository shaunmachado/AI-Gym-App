"""Application settings, loaded from environment variables and `.env` files.

Secrets (database passwords, JWT signing key, AI API keys) are never hardcoded:
they come from the environment or from a git-ignored `.env` file.
"""

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # The repo-root .env is read first; backend/.env (if present) overrides it.
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AI Gym App"
    environment: Literal["development", "test", "production"] = "development"
    api_v1_prefix: str = "/api/v1"

    # PostgreSQL connection strings (SQLAlchemy URL format, psycopg 3 driver).
    database_url: str = "postgresql+psycopg://gym:gym@localhost:5433/ai_gym"
    test_database_url: str = "postgresql+psycopg://gym:gym@localhost:5433/ai_gym_test"
    database_echo: bool = False

    # Authentication
    jwt_secret_key: SecretStr = Field(default=SecretStr(""))
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30
    refresh_cookie_name: str = "refresh_token"
    refresh_cookie_secure: bool = False  # set true in production (HTTPS only)

    # Browser origins allowed to call the API (comma separated in the env var).
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    # AI. Without an API key, knowledge search still works but answers are not written.
    anthropic_api_key: SecretStr | None = None
    anthropic_model: str = "claude-opus-5-5"

    # Retrieval (RAG). The embedding model runs locally; it is downloaded on first use.
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    knowledge_base_dir: Path = REPO_ROOT / "knowledge_base"
    # Passages scoring below this cosine similarity are treated as not relevant.
    rag_min_score: float = 0.55

    # Open Food Facts barcode lookups. They ask clients to send "AppName/Version (ContactEmail)".
    off_base_url: str = "https://world.openfoodfacts.org"
    off_user_agent: str = "AIGymApp/0.1 (self-hosted)"
    off_timeout_seconds: float = 5.0

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip().startswith("["):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("jwt_secret_key")
    @classmethod
    def _require_strong_secret(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < 32:
            raise ValueError(
                "JWT_SECRET_KEY must be set to a random string of at least 32 characters. "
                'Generate one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
