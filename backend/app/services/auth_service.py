"""Registration, login, refresh-token rotation and logout."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import security
from app.config import get_settings
from app.models import RefreshToken, User, UserPreferences, UserProfile
from app.repositories import user_repository
from app.utils.errors import AuthenticationError, ConflictError


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    expires_in: int
    refresh_token: str
    refresh_expires_at: datetime


def register_user(db: Session, email: str, password: str, display_name: str | None = None) -> User:
    email = email.lower()
    if user_repository.get_by_email(db, email) is not None:
        raise ConflictError("An account with this email already exists")
    user = User(
        email=email,
        hashed_password=security.hash_password(password),
        profile=UserProfile(display_name=display_name),
        preferences=UserPreferences(),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # concurrent registration with the same email
        db.rollback()
        raise ConflictError("An account with this email already exists") from None
    db.refresh(user)
    return user


def authenticate(db: Session, email: str, password: str) -> User:
    user = user_repository.get_by_email(db, email)
    valid = security.verify_password(password, user.hashed_password if user else None)
    if user is None or not valid or not user.is_active:
        raise AuthenticationError("Incorrect email or password")
    return user


def login(db: Session, email: str, password: str) -> IssuedTokens:
    user = authenticate(db, email, password)
    user.last_login_at = datetime.now(UTC)
    tokens = _issue_tokens(db, user.id, family_id=security.new_token_family())
    db.commit()
    return tokens


def refresh(db: Session, raw_refresh_token: str | None) -> IssuedTokens:
    """Rotate a refresh token: the presented token is revoked and a new pair is issued.

    Presenting a token that was already used (revoked) means it may have been stolen,
    so every token in its family is revoked and the user must log in again.
    """
    if not raw_refresh_token:
        raise AuthenticationError("Missing refresh token")
    now = datetime.now(UTC)
    stored = user_repository.get_refresh_token_by_hash(db, security.hash_refresh_token(raw_refresh_token))
    if stored is None:
        raise AuthenticationError("Invalid refresh token")
    if stored.revoked_at is not None:
        user_repository.revoke_token_family(db, stored.family_id, now)
        db.commit()
        raise AuthenticationError("Refresh token reuse detected; please log in again")
    if stored.expires_at <= now:
        raise AuthenticationError("Refresh token expired")
    user = user_repository.get_by_id(db, stored.user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("Invalid refresh token")

    stored.revoked_at = now
    tokens = _issue_tokens(db, user.id, family_id=stored.family_id, now=now)
    db.commit()
    return tokens


def logout(db: Session, raw_refresh_token: str | None) -> None:
    """Revoke the whole token family of the presented refresh token (this device's session)."""
    if not raw_refresh_token:
        return
    stored = user_repository.get_refresh_token_by_hash(db, security.hash_refresh_token(raw_refresh_token))
    if stored is not None:
        user_repository.revoke_token_family(db, stored.family_id, datetime.now(UTC))
        db.commit()


def _issue_tokens(db: Session, user_id: int, family_id: str, now: datetime | None = None) -> IssuedTokens:
    settings = get_settings()
    now = now or datetime.now(UTC)
    access_token, expires_in = security.create_access_token(user_id, now=now)
    raw_refresh = security.generate_refresh_token()
    expires_at = now + timedelta(days=settings.refresh_token_expire_days)
    db.add(
        RefreshToken(
            user_id=user_id,
            token_hash=security.hash_refresh_token(raw_refresh),
            family_id=family_id,
            expires_at=expires_at,
        )
    )
    return IssuedTokens(access_token, expires_in, raw_refresh, expires_at)
