"""Request and response bodies for workout programs, their versions and workout templates.

The template shapes (`TemplateRead`, `TemplateExerciseRead`, `NextWorkoutRead`) are a
cross-feature contract used by workout tracking; see docs/api-contracts.md.
"""

from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.models.enums import ScheduleType

NAME = Field(min_length=1, max_length=120)
NOTES = Field(default=None, max_length=2000)

# ---------------------------------------------------------------- responses


class TemplateExerciseRead(BaseModel):
    id: int
    exercise_id: int
    exercise_name: str
    position: int
    target_sets: int
    rep_min: int | None
    rep_max: int | None
    rest_seconds: int | None
    superset_group: int | None
    notes: str | None


class TemplateRead(BaseModel):
    id: int
    name: str
    program_id: int | None
    program_name: str | None
    program_version_id: int | None
    day_of_week: int | None  # ISO weekday, 1 = Monday ... 7 = Sunday
    position: int
    notes: str | None
    exercises: list[TemplateExerciseRead]


class ProgramVersionRead(BaseModel):
    id: int
    version_number: int
    change_summary: str | None
    created_at: datetime
    template_count: int
    is_current: bool
    is_used: bool  # a workout session followed this version; it is frozen


class ProgramVersionDetail(BaseModel):
    id: int
    version_number: int
    change_summary: str | None
    created_at: datetime
    templates: list[TemplateRead]


class ProgramSummary(BaseModel):
    id: int
    name: str
    description: str | None
    schedule_type: ScheduleType
    is_active: bool
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
    current_version_number: int
    template_count: int


class ProgramRead(ProgramSummary):
    current_version: ProgramVersionDetail


class NextWorkoutRead(BaseModel):
    template: TemplateRead | None
    reason: Literal["scheduled_today", "next_in_rotation", "rest_day", "no_active_program"]


# ---------------------------------------------------------------- requests


class _RepRangeCheck(BaseModel):
    @model_validator(mode="after")
    def _check_rep_range(self) -> Self:
        rep_min = getattr(self, "rep_min", None)
        rep_max = getattr(self, "rep_max", None)
        if rep_min is not None and rep_max is not None and rep_min > rep_max:
            raise ValueError("rep_min must not exceed rep_max")
        return self


class TemplateExerciseCreate(_RepRangeCheck):
    """Add an exercise to a template. Targets left out fall back to the user's
    exercise preference, then their general preferences, then 3 x 8-12 with 90 s rest."""

    exercise_id: int
    target_sets: int | None = Field(default=None, ge=1, le=20)
    rep_min: int | None = Field(default=None, ge=1, le=100)
    rep_max: int | None = Field(default=None, ge=1, le=100)
    rest_seconds: int | None = Field(default=None, ge=0, le=1800)
    superset_group: int | None = Field(default=None, ge=1, le=50)
    notes: str | None = NOTES


class TemplateExerciseUpdate(_RepRangeCheck):
    """Partial update: only fields present in the body change. Send null to clear an optional field."""

    exercise_id: int | None = None
    target_sets: int | None = Field(default=None, ge=1, le=20)
    rep_min: int | None = Field(default=None, ge=1, le=100)
    rep_max: int | None = Field(default=None, ge=1, le=100)
    rest_seconds: int | None = Field(default=None, ge=0, le=1800)
    superset_group: int | None = Field(default=None, ge=1, le=50)
    notes: str | None = NOTES


class TemplateDayCreate(BaseModel):
    """A training day created together with its program."""

    name: str = NAME
    day_of_week: int | None = Field(default=None, ge=1, le=7)
    notes: str | None = NOTES
    exercises: list[TemplateExerciseCreate] = Field(default_factory=list, max_length=50)


class TemplateCreate(TemplateDayCreate):
    """Create a standalone template, or (with program_id) add a day to that program."""

    program_id: int | None = None


class TemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    day_of_week: int | None = Field(default=None, ge=1, le=7)
    position: int | None = Field(default=None, ge=0)
    notes: str | None = NOTES


class ExerciseOrderUpdate(BaseModel):
    template_exercise_ids: list[int] = Field(max_length=100)


class ProgramCreate(BaseModel):
    name: str = NAME
    description: str | None = NOTES
    schedule_type: ScheduleType = ScheduleType.WEEKLY
    templates: list[TemplateDayCreate] = Field(default_factory=list, max_length=14)


class ProgramUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = NOTES
    schedule_type: ScheduleType | None = None
