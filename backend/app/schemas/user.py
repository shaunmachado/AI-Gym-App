"""Request and response bodies for the current user's account, profile, preferences and goals."""

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.enums import FitnessGoal, IntensityPreference, LengthUnit, TrainingExperience, WeightUnit


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ProfileRead(ORMModel):
    display_name: str | None
    date_of_birth: date | None
    height_cm: Decimal | None
    current_weight_kg: Decimal | None
    target_weight_kg: Decimal | None
    body_fat_pct: Decimal | None
    weight_unit: WeightUnit
    length_unit: LengthUnit
    training_experience: TrainingExperience | None
    available_equipment: list[str]
    available_days: list[int]
    limitations: str | None
    average_workout_minutes: int | None


class ProfileUpdate(BaseModel):
    """Partial update: only fields present in the request body are changed.

    Body values are metric (cm, kg); the client converts from the user's display units.
    """

    display_name: str | None = Field(default=None, max_length=100)
    date_of_birth: date | None = None
    height_cm: Decimal | None = Field(default=None, gt=0, le=300, decimal_places=1)
    current_weight_kg: Decimal | None = Field(default=None, gt=0, le=700, decimal_places=2)
    target_weight_kg: Decimal | None = Field(default=None, gt=0, le=700, decimal_places=2)
    body_fat_pct: Decimal | None = Field(default=None, ge=2, le=70, decimal_places=1)
    weight_unit: WeightUnit | None = None
    length_unit: LengthUnit | None = None
    training_experience: TrainingExperience | None = None
    available_equipment: list[str] | None = Field(default=None, max_length=50)
    available_days: list[int] | None = Field(default=None, max_length=7)
    limitations: str | None = Field(default=None, max_length=2000)
    average_workout_minutes: int | None = Field(default=None, gt=0, le=600)

    @model_validator(mode="after")
    def _check_days(self) -> "ProfileUpdate":
        if self.available_days is not None:
            if any(day < 1 or day > 7 for day in self.available_days):
                raise ValueError("available_days must be ISO weekdays (1 = Monday ... 7 = Sunday)")
            self.available_days = sorted(set(self.available_days))
        if self.date_of_birth is not None and self.date_of_birth >= date.today():
            raise ValueError("date_of_birth must be in the past")
        return self


class PreferencesRead(ORMModel):
    preferred_split: str | None
    training_days_per_week: int | None
    priority_muscle_groups: list[str]
    preferred_rep_min: int | None
    preferred_rep_max: int | None
    preferred_sets_per_exercise: int | None
    default_rest_seconds: int | None
    intensity: IntensityPreference | None
    equipment_restrictions: str | None


class PreferencesUpdate(BaseModel):
    preferred_split: str | None = Field(default=None, max_length=100)
    training_days_per_week: int | None = Field(default=None, ge=1, le=7)
    priority_muscle_groups: list[str] | None = Field(default=None, max_length=30)
    preferred_rep_min: int | None = Field(default=None, ge=1, le=100)
    preferred_rep_max: int | None = Field(default=None, ge=1, le=100)
    preferred_sets_per_exercise: int | None = Field(default=None, ge=1, le=20)
    default_rest_seconds: int | None = Field(default=None, ge=0, le=1800)
    intensity: IntensityPreference | None = None
    equipment_restrictions: str | None = Field(default=None, max_length=2000)


class GoalRead(ORMModel):
    id: int
    goal: FitnessGoal
    is_primary: bool
    started_at: datetime
    ended_at: datetime | None


class GoalsUpdate(BaseModel):
    """Replaces the user's current goals. Removed goals are ended, not deleted, to keep history."""

    goals: list[FitnessGoal] = Field(min_length=1, max_length=len(FitnessGoal))
    primary: FitnessGoal | None = None

    @model_validator(mode="after")
    def _check_primary(self) -> "GoalsUpdate":
        self.goals = list(dict.fromkeys(self.goals))
        if self.primary is not None and self.primary not in self.goals:
            raise ValueError("primary must be one of goals")
        return self


class UserRead(ORMModel):
    id: int
    email: str
    created_at: datetime
    profile: ProfileRead
    goals: list[GoalRead] = Field(description="Current goals only (ended goals are kept as history)")
