"""Analytics responses. Weights and volumes are numbers in `unit` (the user's profile weight
unit), rounded to 2 decimal places. Estimated 1RM values are estimates (Epley formula)."""

from datetime import date, datetime

from pydantic import BaseModel

from app.analytics.ranges import TimeRange
from app.models.enums import RecordType, TrackingMethod, WeightUnit


class PersonalRecordRead(BaseModel):
    id: int
    exercise_id: int
    exercise_name: str
    record_type: RecordType
    value: float  # weight or volume in `unit`; reps for max_reps_at_weight
    unit: WeightUnit  # the user's weight unit (applies to `value` and `weight`)
    weight: float | None  # weight of the record set (None for unweighted sets)
    reps: int | None
    is_estimate: bool  # true for estimated_1rm
    workout_set_id: int
    session_id: int
    achieved_at: datetime


class WeekCount(BaseModel):
    week_start: date
    workouts: int


class BodyWeightSummary(BaseModel):
    unit: WeightUnit
    latest: float | None
    measured_at: datetime | None
    rolling_avg_7d: float | None


class DashboardRead(BaseModel):
    range: TimeRange
    unit: WeightUnit
    workouts: int
    total_volume: float
    total_sets: int
    current_streak_weeks: int
    workouts_per_week: list[WeekCount]
    recent_records: list[PersonalRecordRead]
    body_weight: BodyWeightSummary


class StrengthPoint(BaseModel):
    date: date
    session_id: int
    best_e1rm: float | None
    max_weight: float | None
    volume: float
    sets: int
    top_set_weight: float | None
    top_set_reps: int | None


class StrengthSummary(BaseModel):
    sessions: int
    best_e1rm: float | None
    max_weight: float | None
    total_volume: float
    improvement_pct: float | None
    improvement_basis: str | None  # "estimated_1rm" or "max_weight"
    pr_count: int
    frequency_per_week: float


class StrengthRead(BaseModel):
    exercise_id: int
    exercise_name: str
    tracking_method: TrackingMethod
    range: TimeRange
    unit: WeightUnit
    e1rm_note: str
    points: list[StrengthPoint]
    summary: StrengthSummary


class VolumeWeek(BaseModel):
    week_start: date
    volume: float
    sets: int
    workouts: int


class VolumeRead(BaseModel):
    range: TimeRange
    unit: WeightUnit
    group_by: str
    weeks: list[VolumeWeek]


class MuscleGroupStat(BaseModel):
    slug: str
    name: str
    direct_sets: int
    indirect_sets: int
    weighted_sets: float
    weekly_direct_sets: float
    weekly_indirect_sets: float
    weekly_weighted_sets: float
    distribution_pct: float  # share of all weighted sets in the period
    last_trained: date | None  # all time, direct or indirect
    days_since_trained: int | None


class MuscleWeekCount(BaseModel):
    direct: int
    indirect: int
    weighted: float


class MuscleWeek(BaseModel):
    week_start: date
    muscles: dict[str, MuscleWeekCount]


class BalanceRead(BaseModel):
    key: str
    label: str
    left_label: str
    left_sets: float
    right_label: str
    right_sets: float
    ratio: float | None
    healthy_min: float
    healthy_max: float
    status: str  # balanced | imbalanced | insufficient_data
    flagged: bool
    explanation: str


class MuscleGroupsRead(BaseModel):
    range: TimeRange
    weeks_in_range: float
    rule: str
    direct_set_weight: float
    indirect_set_weight: float
    muscles: list[MuscleGroupStat]
    weekly: list[MuscleWeek]
    balance: list[BalanceRead]


class BodyWeightPoint(BaseModel):
    measured_at: datetime
    weight: float
    rolling_avg_7d: float


class BodyWeightRead(BaseModel):
    range: TimeRange
    unit: WeightUnit
    points: list[BodyWeightPoint]
    latest: float | None
    change: float | None  # last minus first point in the range


class WeightAtReps(BaseModel):
    weight: float
    reps: int
    date: date


class EstimatePoint(BaseModel):
    date: date
    value: float


class BestEstimate(BaseModel):
    value: float
    weight: float
    reps: int
    date: date


class ExerciseAnalyticsRead(BaseModel):
    exercise_id: int
    exercise_name: str
    tracking_method: TrackingMethod
    range: TimeRange
    unit: WeightUnit
    sessions: int
    total_sets: int
    max_weight: WeightAtReps | None
    max_reps_at_weight: list[WeightAtReps]  # most reps at each weight, heaviest first
    best_e1rm: BestEstimate | None
    e1rm_trend: list[EstimatePoint]  # best estimate per session
    e1rm_note: str
    average_working_weight: float | None
    total_volume: float
    average_reps_per_set: float | None
    frequency_per_week: float
    improvement_pct: float | None
    improvement_basis: str | None
