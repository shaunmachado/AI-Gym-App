from typing import Annotated

from fastapi import APIRouter, Cookie, Response, status

from app.auth.dependencies import DbSession
from app.config import get_settings
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse
from app.schemas.user import UserRead
from app.services import auth_service
from app.services.auth_service import IssuedTokens
from app.services.user_service import current_goals

router = APIRouter(prefix="/auth", tags=["auth"])
settings = get_settings()
REFRESH_COOKIE_PATH = f"{settings.api_v1_prefix}/auth"
RefreshCookie = Annotated[str | None, Cookie(alias=settings.refresh_cookie_name)]


def _set_refresh_cookie(response: Response, tokens: IssuedTokens) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=tokens.refresh_token,
        expires=tokens.refresh_expires_at,
        path=REFRESH_COOKIE_PATH,  # sent only to the auth endpoints
        httponly=True,  # not readable by JavaScript
        secure=settings.refresh_cookie_secure,
        samesite="strict",
    )


def _token_response(response: Response, tokens: IssuedTokens) -> TokenResponse:
    _set_refresh_cookie(response, tokens)
    response.headers["Cache-Control"] = "no-store"
    return TokenResponse(access_token=tokens.access_token, expires_in=tokens.expires_in)


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest, db: DbSession) -> UserRead:
    user = auth_service.register_user(db, body.email, body.password, body.display_name)
    return UserRead.model_validate(
        {
            "id": user.id,
            "email": user.email,
            "created_at": user.created_at,
            "profile": user.profile,
            "goals": current_goals(user),
        }
    )


@router.post("/login")
def login(body: LoginRequest, db: DbSession, response: Response) -> TokenResponse:
    return _token_response(response, auth_service.login(db, body.email, body.password))


@router.post("/refresh")
def refresh(db: DbSession, response: Response, refresh_token: RefreshCookie = None) -> TokenResponse:
    return _token_response(response, auth_service.refresh(db, refresh_token))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(db: DbSession, response: Response, refresh_token: RefreshCookie = None) -> None:
    auth_service.logout(db, refresh_token)
    response.delete_cookie(
        settings.refresh_cookie_name,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.refresh_cookie_secure,
        samesite="strict",
    )
