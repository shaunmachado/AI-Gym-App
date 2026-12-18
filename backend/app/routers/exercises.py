from typing import Annotated

from fastapi import APIRouter, Query, status

from app.auth.dependencies import CurrentUser, DbSession
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern, MuscleRole
from app.repositories import exercise_repository
from app.schemas.common import Page
from app.schemas.exercise import (
    ExerciseCreate,
    ExercisePreferenceRead,
    ExercisePreferenceUpdate,
    ExerciseRead,
    ExerciseSummary,
    ExerciseUpdate,
    MuscleGroupRead,
)
from app.services import exercise_service

router = APIRouter(tags=["exercises"])


@router.get("/exercises")
def list_exercises(
    user: CurrentUser,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=100, description="Name contains (case-insensitive)")] = None,
    muscle: Annotated[str | None, Query(description="Muscle group slug, e.g. chest")] = None,
    muscle_role: MuscleRole | None = None,
    category: ExerciseCategory | None = None,
    movement_pattern: MovementPattern | None = None,
    mechanics: Mechanics | None = None,
    equipment: Annotated[str | None, Query(max_length=50)] = None,
    custom_only: bool = False,
    include_archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[ExerciseSummary]:
    items, total = exercise_repository.search(
        db,
        user.id,
        query=q,
        muscle=muscle,
        muscle_role=muscle_role,
        category=category,
        movement_pattern=movement_pattern,
        mechanics=mechanics,
        equipment=equipment,
        custom_only=custom_only,
        include_archived=include_archived,
        limit=limit,
        offset=offset,
    )
    return Page(items=[exercise_service.to_summary(e) for e in items], total=total, limit=limit, offset=offset)


@router.get("/exercises/{exercise_id}")
def get_exercise(exercise_id: int, user: CurrentUser, db: DbSession) -> ExerciseRead:
    return exercise_service.to_read(exercise_service.get_visible_exercise(db, user, exercise_id), user.id)


@router.post("/exercises", status_code=status.HTTP_201_CREATED)
def create_exercise(body: ExerciseCreate, user: CurrentUser, db: DbSession) -> ExerciseRead:
    """Create a custom exercise visible only to the current user."""
    return exercise_service.to_read(exercise_service.create_custom_exercise(db, user, body), user.id)


@router.patch("/exercises/{exercise_id}")
def update_exercise(exercise_id: int, body: ExerciseUpdate, user: CurrentUser, db: DbSession) -> ExerciseRead:
    """Edit or archive (`is_archived`) one of the user's custom exercises. Library exercises are read-only."""
    return exercise_service.to_read(exercise_service.update_custom_exercise(db, user, exercise_id, body), user.id)


@router.get("/exercises/{exercise_id}/preference")
def get_exercise_preference(exercise_id: int, user: CurrentUser, db: DbSession) -> ExercisePreferenceRead:
    return exercise_service.get_preference(db, user, exercise_id)


@router.put("/exercises/{exercise_id}/preference")
def set_exercise_preference(
    exercise_id: int, body: ExercisePreferenceUpdate, user: CurrentUser, db: DbSession
) -> ExercisePreferenceRead:
    return exercise_service.set_preference(db, user, exercise_id, body)


@router.get("/exercise-preferences")
def list_exercise_preferences(user: CurrentUser, db: DbSession) -> list[ExercisePreferenceRead]:
    """The preferences the user has saved, ordered by exercise name."""
    return exercise_service.list_preferences(db, user)


@router.get("/muscle-groups")
def list_muscle_groups(_: CurrentUser, db: DbSession) -> list[MuscleGroupRead]:
    return [MuscleGroupRead.model_validate(m) for m in exercise_repository.list_muscle_groups(db)]
