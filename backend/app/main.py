"""FastAPI application factory and entry point.

Run locally with:  uvicorn app.main:app --reload   (from the backend/ folder)
Interactive API docs: http://localhost:8000/docs
"""

from fastapi import FastAPI, Request, status
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import ai, analytics, auth, body, exercises, health, nutrition, nutrition_library, users, workouts
from app.routers import programs as programs_router
from app.routers import templates as templates_router
from app.utils.errors import AppError


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="AI personal trainer: workout tracking, analytics and coaching.",
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppError)
    async def _handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def _handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        try:
            return await request_validation_exception_handler(request, exc)
        except ValueError:
            # The usual answer repeats the input, and a JSON body can carry values that cannot be
            # sent back as JSON: a lone surrogate in text, or NaN and 1e999 as numbers.
            detail = "The request has text that is not valid Unicode or a number that is not finite"
            return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, content={"detail": detail})

    app.include_router(health.router, prefix=settings.api_v1_prefix)
    app.include_router(auth.router, prefix=settings.api_v1_prefix)
    app.include_router(users.router, prefix=settings.api_v1_prefix)
    app.include_router(exercises.router, prefix=settings.api_v1_prefix)
    app.include_router(programs_router.router, prefix=settings.api_v1_prefix)
    app.include_router(templates_router.router, prefix=settings.api_v1_prefix)
    app.include_router(workouts.router, prefix=settings.api_v1_prefix)
    app.include_router(analytics.router, prefix=settings.api_v1_prefix)
    app.include_router(body.router, prefix=settings.api_v1_prefix)
    app.include_router(ai.router, prefix=settings.api_v1_prefix)
    app.include_router(nutrition.router, prefix=settings.api_v1_prefix)
    app.include_router(nutrition_library.router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
