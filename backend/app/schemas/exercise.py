"""Exercise library schemas."""

from app.models.enums import (
    Difficulty,
    ExerciseCategory,
    Mechanics,
    MovementPattern,
    MuscleRole,
    TrackingMethod,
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
