"""Workout tracking schemas: sessions, their exercises and sets, history and export."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.models.enums import RecordType, SetType, TrackingMethod, WeightUnit, WorkoutStatus
from app.schemas.common import ORMModel

Rir = Annotated[Decimal, Field(ge=0, le=10, max_digits=3, decimal_places=1)]
Rpe = Annotated[Decimal, Field(ge=1, le=10, max_digits=3, decimal_places=1)]
Weight = Annotated[Decimal, Field(ge=0, le=99999, max_digits=7, decimal_places=2)]
Reps = Annotated[int, Field(ge=0, le=1000)]
Notes = Annotated[str, Field(max_length=2000)]


# ---------- Requests ----------


class WorkoutStart(BaseModel):
    """Start a session from a template, or an empty one when `template_id` is omitted.

    `client_id` makes the request idempotent: retrying with the same id returns the
    session created the first time instead of a duplicate.
    """

    template_id: int | None = None
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    client_id: uuid.UUID | None = None
    started_at: datetime | None = None


class WorkoutRepeat(BaseModel):
    client_id: uuid.UUID | None = None
    started_at: datetime | None = None


class WorkoutUpdate(BaseModel):
    """`status` moves an active session between `in_progress` and `paused`.
    `ended_at` can only be edited on completed workouts."""

    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    notes: Notes | None = None
    started_at: datetime | None = None
    ended_at: datetime | None = None
    status: Literal["in_progress", "paused"] | None = None


class WorkoutFinish(BaseModel):
    ended_at: datetime | None = None
    notes: Notes | None = None


class _Targets(BaseModel):
    target_sets: Annotated[int, Field(ge=1, le=20)] | None = None
    rep_min: Annotated[int, Field(ge=0, le=1000)] | None = None
    rep_max: Annotated[int, Field(ge=0, le=1000)] | None = None
    rest_seconds: Annotated[int, Field(ge=0, le=3600)] | None = None
    superset_group: Annotated[int, Field(ge=0)] | None = None
    notes: Notes | None = None

    @model_validator(mode="after")
    def _rep_range(self):
        if self.rep_min is not None and self.rep_max is not None and self.rep_min > self.rep_max:
            raise ValueError("rep_min must not exceed rep_max")
        return self


class WorkoutExerciseAdd(_Targets):
    exercise_id: int


class WorkoutExerciseUpdate(_Targets):
    position: Annotated[int, Field(ge=0)] | None = None


class WorkoutExerciseReplace(BaseModel):
    exercise_id: int


class ExerciseOrder(BaseModel):
    """Every workout-exercise id of the session, in the new order."""

    workout_exercise_ids: list[int]


class _SetFields(BaseModel):
    set_type: SetType | None = None
    weight: Weight | None = None
    weight_unit: WeightUnit | None = None
    reps: Reps | None = None
    duration_seconds: Annotated[int, Field(ge=0, le=86400)] | None = None
    distance_m: Annotated[Decimal, Field(ge=0, max_digits=9, decimal_places=2)] | None = None
    rir: Rir | None = None
    rpe: Rpe | None = None
    notes: Notes | None = None


class SetCreate(_SetFields):
    """Fields left out are filled in: weight, unit and reps from the previous set of
    the exercise, else from the previous performance; the unit falls back to the
    user's profile unit."""

    is_completed: bool = False


class SetUpdate(_SetFields):
    is_completed: bool | None = None


# ---------- Responses ----------


class WorkoutSetRead(ORMModel):
    id: int
    position: int
    set_type: SetType
    weight: Decimal | None
    weight_unit: WeightUnit | None
    reps: int | None
    duration_seconds: int | None
    distance_m: Decimal | None
    rir: Decimal | None
    rpe: Decimal | None
    is_completed: bool
    completed_at: datetime | None
    notes: str | None


class PreviousSet(BaseModel):
    position: int
    set_type: SetType
    weight: Decimal | None
    weight_unit: WeightUnit | None
    reps: int | None
    duration_seconds: int | None
    distance_m: Decimal | None
    rir: Decimal | None
    rpe: Decimal | None


class PreviousPerformance(BaseModel):
    """The completed sets of this exercise from the user's most recent earlier completed session."""

    session_id: int
    session_name: str
    date: datetime
    sets: list[PreviousSet]


class WorkoutExerciseRead(BaseModel):
    id: int
    exercise_id: int
    exercise_name: str
    tracking_method: TrackingMethod
    template_exercise_id: int | None
    position: int
    target_sets: int | None
    rep_min: int | None
    rep_max: int | None
    rest_seconds: int | None
    superset_group: int | None
    notes: str | None
    sets: list[WorkoutSetRead]
    previous: PreviousPerformance | None = None


class WorkoutSummary(BaseModel):
    id: int
    client_id: uuid.UUID
    template_id: int | None
    program_version_id: int | None
    name: str
    status: WorkoutStatus
    started_at: datetime
    ended_at: datetime | None
    # Set while the session is paused: when the pause began.
    paused_at: datetime | None
    paused_seconds: int
    duration_seconds: int | None
    notes: str | None
    exercise_names: list[str]
    completed_sets: int
    # Sum of weight x reps of completed non-warmup sets, in `volume_unit` (the profile unit).
    volume: Decimal
    volume_unit: WeightUnit


class WorkoutDetail(WorkoutSummary):
    created_at: datetime
    updated_at: datetime
    # The user's default rest, for exercises without their own rest_seconds.
    default_rest_seconds: int
    exercises: list[WorkoutExerciseRead]


class NewPersonalRecord(BaseModel):
    exercise_id: int
    workout_set_id: int
    record_type: RecordType
    value: Decimal
    weight_unit: WeightUnit | None
    achieved_at: datetime


class WorkoutFinishResult(WorkoutDetail):
    new_personal_records: list[NewPersonalRecord] = []


class ExerciseHistoryEntry(BaseModel):
    session_id: int
    session_name: str
    date: datetime
    sets: list[WorkoutSetRead]
    volume: Decimal
    volume_unit: WeightUnit


class ActiveWorkoutConflict(BaseModel):
    message: str
    active_workout_id: int
