from sqlalchemy import select

from app.config import get_settings
from app.models import RefreshToken, User
from tests.conftest import PASSWORD, login, register

COOKIE = get_settings().refresh_cookie_name


def test_register_creates_user_with_profile_and_hashed_password(client, db):
    body = register(client, email="New.Lifter@Example.com")
    assert body["email"] == "new.lifter@example.com"
    assert body["goals"] == []
    assert body["profile"]["weight_unit"] == "lb"
    assert "password" not in str(body).lower()

    user = db.scalar(select(User).where(User.email == "new.lifter@example.com"))
    assert user.hashed_password != PASSWORD
    assert user.preferences is not None


def test_register_duplicate_email_is_conflict(client):
    register(client)
    response = client.post("/api/v1/auth/register", json={"email": "LIFTER@example.com", "password": PASSWORD})
    assert response.status_code == 409


def test_register_rejects_weak_password_and_bad_email(client):
    weak = client.post("/api/v1/auth/register", json={"email": "a@example.com", "password": "short"})
    letters_only = client.post("/api/v1/auth/register", json={"email": "a@example.com", "password": "onlyletters"})
    bad_email = client.post("/api/v1/auth/register", json={"email": "not-an-email", "password": PASSWORD})
    assert weak.status_code == letters_only.status_code == bad_email.status_code == 422


def test_login_returns_access_token_and_httponly_refresh_cookie(client):
    register(client)
    response = client.post("/api/v1/auth/login", json={"email": "lifter@example.com", "password": PASSWORD})
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] > 0
    assert "refresh_token" not in body
    set_cookie = response.headers["set-cookie"]
    assert f"{COOKIE}=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Path=/api/v1/auth" in set_cookie


def test_login_with_wrong_password_or_unknown_email_fails_identically(client):
    register(client)
    wrong = client.post("/api/v1/auth/login", json={"email": "lifter@example.com", "password": "Wrong1234"})
    unknown = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_protected_endpoint_requires_valid_token(client):
    assert client.get("/api/v1/users/me").status_code == 401
    bad = client.get("/api/v1/users/me", headers={"Authorization": "Bearer not-a-token"})
    assert bad.status_code == 401


def test_refresh_rotates_the_refresh_token(client, db):
    register(client)
    login(client)
    first_cookie = client.cookies.get(COOKIE)

    response = client.post("/api/v1/auth/refresh")
    assert response.status_code == 200
    new_access = response.json()["access_token"]
    assert client.cookies.get(COOKIE) != first_cookie
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {new_access}"}).status_code == 200


def test_reusing_a_rotated_refresh_token_revokes_the_family(client, db):
    register(client)
    login(client)
    stolen = client.cookies.get(COOKIE)
    assert client.post("/api/v1/auth/refresh").status_code == 200
    current = client.cookies.get(COOKIE)

    client.cookies.clear()
    client.cookies.set(COOKIE, stolen, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh").status_code == 401

    # The legitimate, most recent token no longer works either.
    client.cookies.clear()
    client.cookies.set(COOKIE, current, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh").status_code == 401
    assert all(token.revoked_at is not None for token in db.scalars(select(RefreshToken)))


def test_refresh_without_cookie_is_unauthorized(client):
    assert client.post("/api/v1/auth/refresh").status_code == 401


def test_logout_revokes_refresh_token_and_clears_cookie(client):
    register(client)
    login(client)
    token = client.cookies.get(COOKIE)
    response = client.post("/api/v1/auth/logout")
    assert response.status_code == 204
    assert client.cookies.get(COOKIE) is None

    client.cookies.clear()
    client.cookies.set(COOKIE, token, path="/api/v1/auth")
    assert client.post("/api/v1/auth/refresh").status_code == 401


def test_inactive_user_cannot_log_in_or_use_token(client, db):
    register(client)
    token = login(client)
    user = db.scalar(select(User).where(User.email == "lifter@example.com"))
    user.is_active = False
    db.flush()
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert (
        client.post("/api/v1/auth/login", json={"email": "lifter@example.com", "password": PASSWORD}).status_code == 401
    )
