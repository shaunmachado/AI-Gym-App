from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.analytics.ranges import TimeRange
from app.auth.dependencies import CurrentUser, DbSession
from app.schemas.analytics import (
    BodyWeightRead,
    DashboardRead,
    ExerciseAnalyticsRead,
    MuscleGroupsRead,
    PersonalRecordRead,
    StrengthRead,
    VolumeRead,
)
from app.services import analytics_service

router = APIRouter(tags=["analytics"])

RangeParam = Annotated[TimeRange, Query(alias="range", description="7d, 30d, 90d, 6m, 1y or all")]


@router.get("/analytics/dashboard")
def dashboard(user: CurrentUser, db: DbSession, time_range: RangeParam = TimeRange.D30) -> DashboardRead:
    return analytics_service.get_dashboard(db, user, time_range)


@router.get("/analytics/strength")
def strength(
    exercise_id: int, user: CurrentUser, db: DbSession, time_range: RangeParam = TimeRange.D90
) -> StrengthRead:
    return analytics_service.get_strength(db, user, exercise_id, time_range)


@router.get("/analytics/volume")
def volume(
    user: CurrentUser,
    db: DbSession,
    time_range: RangeParam = TimeRange.D90,
    group_by: Literal["week"] = "week",
) -> VolumeRead:
    return analytics_service.get_volume(db, user, time_range)


@router.get("/analytics/muscle-groups")
def muscle_groups(user: CurrentUser, db: DbSession, time_range: RangeParam = TimeRange.D30) -> MuscleGroupsRead:
    return analytics_service.get_muscle_groups(db, user, time_range)


@router.get("/analytics/personal-records")
def personal_records(
    user: CurrentUser,
    db: DbSession,
    exercise_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[PersonalRecordRead]:
    return analytics_service.list_personal_records(db, user, exercise_id=exercise_id, limit=limit)


@router.get("/analytics/body-weight")
def body_weight(user: CurrentUser, db: DbSession, time_range: RangeParam = TimeRange.D90) -> BodyWeightRead:
    return analytics_service.get_body_weight(db, user, time_range)


@router.get("/exercises/{exercise_id}/analytics")
def exercise_analytics(
    exercise_id: int, user: CurrentUser, db: DbSession, time_range: RangeParam = TimeRange.ALL
) -> ExerciseAnalyticsRead:
    return analytics_service.get_exercise_analytics(db, user, exercise_id, time_range)
