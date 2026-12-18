"""Live workout tracking, workout history, exercise history and export."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response, status
from fastapi.responses import JSONResponse

from app.auth.dependencies import CurrentUser, DbSession
from app.models import WorkoutSession
from app.models.enums import WorkoutStatus
from app.schemas.common import Page
from app.schemas.workout import (
    ActiveWorkoutConflict,
    ExerciseHistoryEntry,
    ExerciseOrder,
    NewPersonalRecord,
    SetCreate,
    SetUpdate,
    WorkoutDetail,
    WorkoutExerciseAdd,
    WorkoutExerciseRead,
    WorkoutExerciseReplace,
    WorkoutExerciseUpdate,
    WorkoutFinish,
    WorkoutFinishResult,
    WorkoutRepeat,
    WorkoutSetRead,
    WorkoutStart,
    WorkoutSummary,
    WorkoutUpdate,
)
from app.services import workout_service
from app.services.workout_service import ActiveWorkoutExistsError

router = APIRouter(tags=["workouts"])

_CONFLICT_RESPONSE = {
    status.HTTP_409_CONFLICT: {
        "model": ActiveWorkoutConflict,
        "description": "Another workout is active. `detail.active_workout_id` is its id.",
    }
}


def _started(response: Response, result: tuple[WorkoutSession, bool], db: DbSession, user: CurrentUser):
    session, created = result
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return workout_service.to_detail(db, user, session)


def _active_conflict(exc: ActiveWorkoutExistsError) -> HTTPException:
    body = ActiveWorkoutConflict(message=exc.detail, active_workout_id=exc.session_id)
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=body.model_dump())


# ---------- sessions ----------


@router.post("/workouts", status_code=status.HTTP_201_CREATED, responses=_CONFLICT_RESPONSE)
def start_workout(body: WorkoutStart, response: Response, user: CurrentUser, db: DbSession) -> WorkoutDetail:
    """Start a workout. Returns 201, or 200 with the existing session when `client_id` was already used."""
    try:
        result = workout_service.start_workout(db, user, body)
    except ActiveWorkoutExistsError as exc:
        raise _active_conflict(exc) from None
    return _started(response, result, db, user)


@router.get("/workouts")
def list_workouts(
    user: CurrentUser,
    db: DbSession,
    status_: Annotated[WorkoutStatus | None, Query(alias="status")] = None,
    date_from: Annotated[datetime | None, Query(description="Started at or after (ISO 8601)")] = None,
    date_to: Annotated[datetime | None, Query(description="Started at or before (ISO 8601)")] = None,
    exercise_id: int | None = None,
    template_id: int | None = None,
    q: Annotated[str | None, Query(max_length=100, description="Name contains (case-insensitive)")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[WorkoutSummary]:
    items, total = workout_service.list_workouts(
        db,
        user,
        status=status_,
        date_from=date_from,
        date_to=date_to,
        exercise_id=exercise_id,
        template_id=template_id,
        query=q,
        limit=limit,
        offset=offset,
    )
    return Page(items=[workout_service.to_summary(user, s) for s in items], total=total, limit=limit, offset=offset)


@router.get("/workouts/active")
def get_active_workout(user: CurrentUser, db: DbSession) -> WorkoutDetail:
    return workout_service.to_detail(db, user, workout_service.get_active_workout(db, user))


@router.get("/workouts/export", response_model=None)
def export_workouts(user: CurrentUser, db: DbSession, format: Literal["csv", "json"] = "json") -> Response:
    """All completed workouts. CSV has one row per completed set."""
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    filename = f"workouts-{stamp}.{format}"
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if format == "csv":
        return Response(workout_service.export_csv(db, user), media_type="text/csv; charset=utf-8", headers=headers)
    data = [w.model_dump(mode="json") for w in workout_service.export_json(db, user)]
    return JSONResponse(data, headers=headers)


@router.get("/workouts/{workout_id}")
def get_workout(workout_id: int, user: CurrentUser, db: DbSession) -> WorkoutDetail:
    return workout_service.to_detail(db, user, workout_service.get_workout(db, user, workout_id))


@router.patch("/workouts/{workout_id}")
def update_workout(workout_id: int, body: WorkoutUpdate, user: CurrentUser, db: DbSession) -> WorkoutDetail:
    return workout_service.to_detail(db, user, workout_service.update_workout(db, user, workout_id, body))


@router.delete("/workouts/{workout_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workout(workout_id: int, user: CurrentUser, db: DbSession) -> None:
    workout_service.delete_workout(db, user, workout_id)


@router.post("/workouts/{workout_id}/finish")
def finish_workout(
    workout_id: int, user: CurrentUser, db: DbSession, body: WorkoutFinish | None = None
) -> WorkoutFinishResult:
    session, records = workout_service.finish_workout(db, user, workout_id, body or WorkoutFinish())
    detail = workout_service.to_detail(db, user, session)
    return WorkoutFinishResult(
        **detail.model_dump(),
        new_personal_records=[NewPersonalRecord.model_validate(r, from_attributes=True) for r in records],
    )


@router.post("/workouts/{workout_id}/repeat", status_code=status.HTTP_201_CREATED, responses=_CONFLICT_RESPONSE)
def repeat_workout(
    workout_id: int, response: Response, user: CurrentUser, db: DbSession, body: WorkoutRepeat | None = None
) -> WorkoutDetail:
    try:
        result = workout_service.repeat_workout(db, user, workout_id, body or WorkoutRepeat())
    except ActiveWorkoutExistsError as exc:
        raise _active_conflict(exc) from None
    return _started(response, result, db, user)


# ---------- exercises in a session ----------


@router.post("/workouts/{workout_id}/exercises", status_code=status.HTTP_201_CREATED)
def add_exercise(workout_id: int, body: WorkoutExerciseAdd, user: CurrentUser, db: DbSession) -> WorkoutExerciseRead:
    we = workout_service.add_exercise(db, user, workout_id, body)
    return workout_service.workout_exercise_read(db, user, we)


@router.put("/workouts/{workout_id}/exercise-order")
def reorder_exercises(workout_id: int, body: ExerciseOrder, user: CurrentUser, db: DbSession) -> WorkoutDetail:
    session = workout_service.reorder_exercises(db, user, workout_id, body.workout_exercise_ids)
    return workout_service.to_detail(db, user, session)


@router.patch("/workout-exercises/{workout_exercise_id}")
def update_workout_exercise(
    workout_exercise_id: int, body: WorkoutExerciseUpdate, user: CurrentUser, db: DbSession
) -> WorkoutExerciseRead:
    we = workout_service.update_workout_exercise(db, user, workout_exercise_id, body)
    return workout_service.workout_exercise_read(db, user, we)


@router.post("/workout-exercises/{workout_exercise_id}/replace")
def replace_exercise(
    workout_exercise_id: int, body: WorkoutExerciseReplace, user: CurrentUser, db: DbSession
) -> WorkoutExerciseRead:
    we = workout_service.replace_exercise(db, user, workout_exercise_id, body.exercise_id)
    return workout_service.workout_exercise_read(db, user, we)


@router.delete("/workout-exercises/{workout_exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workout_exercise(workout_exercise_id: int, user: CurrentUser, db: DbSession) -> None:
    workout_service.delete_workout_exercise(db, user, workout_exercise_id)


# ---------- sets ----------


@router.post("/workout-exercises/{workout_exercise_id}/sets", status_code=status.HTTP_201_CREATED)
def add_set(
    workout_exercise_id: int, user: CurrentUser, db: DbSession, body: SetCreate | None = None
) -> WorkoutSetRead:
    return WorkoutSetRead.model_validate(workout_service.add_set(db, user, workout_exercise_id, body or SetCreate()))


@router.patch("/sets/{set_id}")
def update_set(set_id: int, body: SetUpdate, user: CurrentUser, db: DbSession) -> WorkoutSetRead:
    return WorkoutSetRead.model_validate(workout_service.update_set(db, user, set_id, body))


@router.delete("/sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_set(set_id: int, user: CurrentUser, db: DbSession) -> None:
    workout_service.delete_set(db, user, set_id)


# ---------- exercise history ----------


@router.get("/exercises/{exercise_id}/history")
def exercise_history(
    exercise_id: int,
    user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[ExerciseHistoryEntry]:
    """Every completed workout containing the exercise, newest first."""
    items, total = workout_service.exercise_history(db, user, exercise_id, limit=limit, offset=offset)
    return Page(items=items, total=total, limit=limit, offset=offset)
