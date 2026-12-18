"""Exercise library schemas."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.models.enums import (
    Difficulty,
    ExerciseCategory,
    ExercisePreferenceStatus,
    Mechanics,
    MovementPattern,
    MuscleRole,
    TrackingMethod,
    WeightUnit,
)
from app.schemas.common import ORMModel


class MuscleGroupRead(ORMModel):
    id: int
    slug: str
    name: str
    region: str


class ExerciseMuscleRead(ORMModel):
    slug: str
    name: str
    role: MuscleRole


class ExerciseSummary(ORMModel):
    id: int
    name: str
    category: ExerciseCategory
    movement_pattern: MovementPattern
    mechanics: Mechanics
    tracking_method: TrackingMethod
    is_custom: bool
    is_archived: bool
    primary_muscles: list[str]  # muscle group slugs
    secondary_muscles: list[str]


class ExerciseRead(ExerciseSummary):
    slug: str
    difficulty: Difficulty
    equipment: list[str]
    instructions: str | None
    muscles: list[ExerciseMuscleRead]
    alternatives: list[ExerciseSummary]


# --- Custom exercises -------------------------------------------------------------------------

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
EquipmentItem = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
MuscleSlug = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


def _check_muscles(primary: list[str] | None, secondary: list[str] | None) -> None:
    if primary is not None and not primary:
        raise ValueError("At least one primary muscle is required")
    if primary and secondary and set(primary) & set(secondary):
        raise ValueError("A muscle cannot be both primary and secondary")


class ExerciseCreate(BaseModel):
    """A custom exercise owned by the current user. Muscles are muscle-group slugs (see /muscle-groups)."""

    name: Name
    category: ExerciseCategory
    movement_pattern: MovementPattern
    mechanics: Mechanics
    difficulty: Difficulty = Difficulty.BEGINNER
    tracking_method: TrackingMethod = TrackingMethod.WEIGHT_REPS
    equipment: list[EquipmentItem] = Field(default_factory=list, max_length=20)
    instructions: str | None = Field(default=None, max_length=5000)
    primary_muscles: list[MuscleSlug] = Field(min_length=1, max_length=10)
    secondary_muscles: list[MuscleSlug] = Field(default_factory=list, max_length=10)
    alternative_ids: list[int] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _validate(self) -> "ExerciseCreate":
        _check_muscles(self.primary_muscles, self.secondary_muscles)
        return self


class ExerciseUpdate(BaseModel):
    """Partial update of a custom exercise: only fields present in the body change.

    `primary_muscles`, `secondary_muscles` and `alternative_ids` replace the current lists.
    `is_archived` hides the exercise from the library without deleting its history.
    """

    name: Name | None = None
    category: ExerciseCategory | None = None
    movement_pattern: MovementPattern | None = None
    mechanics: Mechanics | None = None
    difficulty: Difficulty | None = None
    tracking_method: TrackingMethod | None = None
    equipment: list[EquipmentItem] | None = Field(default=None, max_length=20)
    instructions: str | None = Field(default=None, max_length=5000)
    primary_muscles: list[MuscleSlug] | None = Field(default=None, max_length=10)
    secondary_muscles: list[MuscleSlug] | None = Field(default=None, max_length=10)
    alternative_ids: list[int] | None = Field(default=None, max_length=20)
    is_archived: bool | None = None

    @model_validator(mode="after")
    def _validate(self) -> "ExerciseUpdate":
        nullable = {"instructions"}
        for field in self.model_fields_set - nullable:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        _check_muscles(self.primary_muscles, self.secondary_muscles)
        return self


# --- Per-exercise preferences -----------------------------------------------------------------


class ExercisePreferenceUpdate(BaseModel):
    """Full replacement of the user's preference and progression parameters for one exercise."""

    status: ExercisePreferenceStatus = ExercisePreferenceStatus.NEUTRAL
    target_sets: int | None = Field(default=None, ge=1, le=20)
    rep_min: int | None = Field(default=None, ge=1, le=100)
    rep_max: int | None = Field(default=None, ge=1, le=100)
    rest_seconds: int | None = Field(default=None, ge=0, le=1800)
    weight_increment: Decimal | None = Field(default=None, gt=0, le=100, decimal_places=3)
    weight_unit: WeightUnit | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _validate(self) -> "ExercisePreferenceUpdate":
        if self.rep_min is not None and self.rep_max is not None and self.rep_min > self.rep_max:
            raise ValueError("rep_min must not exceed rep_max")
        if (self.weight_increment is None) != (self.weight_unit is None):
            raise ValueError("weight_increment and weight_unit must be given together")
        return self


class ExercisePreferenceRead(BaseModel):
    """`updated_at` is null when the user has not saved a preference (the values are defaults)."""

    exercise_id: int
    exercise_name: str
    status: ExercisePreferenceStatus
    target_sets: int | None
    rep_min: int | None
    rep_max: int | None
    rest_seconds: int | None
    weight_increment: Decimal | None
    weight_unit: WeightUnit | None
    notes: str | None
    updated_at: datetime | None
