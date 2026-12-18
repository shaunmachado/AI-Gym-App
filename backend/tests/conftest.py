"""Test fixtures.

Tests run against a real PostgreSQL database (TEST_DATABASE_URL). The schema is
built once per run with the Alembic migrations, so migrations are tested too.
Each test runs inside a transaction that is rolled back afterwards, so tests are
isolated and leave no data behind.
"""

import os
from collections.abc import Iterator

os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("JWT_SECRET_KEY", "test-only-secret-key-that-is-long-enough-1234")

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.orm import Session

from app.config import BACKEND_DIR, get_settings
from app.database import get_db
from app.main import app

PASSWORD = "Sup3rSecret!"


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    settings = get_settings()
    if settings.test_database_url == settings.database_url:
        pytest.exit("TEST_DATABASE_URL must differ from DATABASE_URL: tests wipe the test database.")
    engine = create_engine(settings.test_database_url)
    with engine.begin() as conn:  # start from an empty schema
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    config.set_main_option("sqlalchemy.url", settings.test_database_url.replace("%", "%%"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    yield engine
    engine.dispose()


@pytest.fixture
def connection(engine: Engine) -> Iterator[Connection]:
    with engine.connect() as conn:
        transaction = conn.begin()
        yield conn
        transaction.rollback()


@pytest.fixture
def db(connection: Connection) -> Iterator[Session]:
    # Service-layer commits become savepoint releases inside the outer transaction.
    session = Session(bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False)
    yield session
    session.close()


@pytest.fixture
def client(db: Session) -> Iterator[TestClient]:
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def register(client: TestClient, email: str = "lifter@example.com", password: str = PASSWORD) -> dict:
    response = client.post("/api/v1/auth/register", json={"email": email, "password": password})
    assert response.status_code == 201, response.text
    return response.json()


def login(client: TestClient, email: str = "lifter@example.com", password: str = PASSWORD) -> str:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


@pytest.fixture
def auth_headers(client: TestClient) -> dict[str, str]:
    register(client)
    return {"Authorization": f"Bearer {login(client)}"}


def headers_for(client: TestClient, email: str) -> dict[str, str]:
    """Register (if needed) and log in a user; return Authorization headers."""
    client.post("/api/v1/auth/register", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {login(client, email=email)}"}


@pytest.fixture
def library(db: Session) -> dict[str, int]:
    """Seed the global exercise library; returns {exercise slug: id}."""
    from sqlalchemy import select

    from app.models import Exercise
    from app.seed.__main__ import seed

    seed(db)
    return {e.slug: e.id for e in db.scalars(select(Exercise).where(Exercise.owner_user_id.is_(None)))}
