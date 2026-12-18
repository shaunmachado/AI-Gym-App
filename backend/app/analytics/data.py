"""Loading the rows analytics needs, already filtered by the counting rules and converted
into the user's weight unit."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.analytics.ranges import to_utc_date
from app.models import Exercise, ExerciseMuscle, MuscleGroup, User, WorkoutExercise, WorkoutSession, WorkoutSet
from app.models.enums import MovementPattern, MuscleRole, SetType, TrackingMethod, WeightUnit, WorkoutStatus
from app.utils.units import convert


@dataclass(frozen=True)
class WorkSet:
    """A counted set. `weight` is in the requested unit (full precision), `raw_weight` as entered."""

    set_id: int
    session_id: int
    exercise_id: int
    exercise_position: int
    position: int
    started_at: datetime
    weight: Decimal | None
    raw_weight: Decimal | None
    raw_unit: WeightUnit | None
    reps: int | None
    set_type: SetType
    tracking_method: TrackingMethod
    movement_pattern: MovementPattern

    @property
    def day(self) -> date:
        return to_utc_date(self.started_at)


def user_weight_unit(user: User) -> WeightUnit:
    return user.profile.weight_unit if user.profile is not None else WeightUnit.LB


def _counted(query: Select, user_id: int) -> Select:
    """Apply the counting rules: completed, non-warm-up sets from the user's completed sessions."""
    return (
        query.select_from(WorkoutSet)
        .join(WorkoutExercise, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
        .join(WorkoutSession, WorkoutExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutStatus.COMPLETED,
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.set_type != SetType.WARMUP,
        )
    )


def counted_sets_query(user_id: int) -> Select:
    return (
        _counted(select(WorkoutSet, WorkoutExercise, WorkoutSession, Exercise), user_id)
        .join(Exercise, WorkoutExercise.exercise_id == Exercise.id)
        .order_by(WorkoutSession.started_at, WorkoutSession.id, WorkoutExercise.position, WorkoutSet.position)
    )


def last_session_by_exercise(db: Session, user_id: int) -> dict[int, datetime]:
    """Start of the most recent completed session in which each exercise had a counted set."""
    query = _counted(select(WorkoutExercise.exercise_id, func.max(WorkoutSession.started_at)), user_id)
    return {exercise_id: last for exercise_id, last in db.execute(query.group_by(WorkoutExercise.exercise_id))}


def load_sets(
    db: Session,
    user_id: int,
    unit: WeightUnit,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    exercise_id: int | None = None,
    session_id: int | None = None,
) -> list[WorkSet]:
    query = counted_sets_query(user_id)
    if since is not None:
        query = query.where(WorkoutSession.started_at >= since)
    if until is not None:
        query = query.where(WorkoutSession.started_at <= until)
    if exercise_id is not None:
        query = query.where(WorkoutExercise.exercise_id == exercise_id)
    if session_id is not None:
        query = query.where(WorkoutSession.id == session_id)
    return [_to_work_set(ws, we, session, exercise, unit) for ws, we, session, exercise in db.execute(query)]


def _to_work_set(
    ws: WorkoutSet, we: WorkoutExercise, session: WorkoutSession, exercise: Exercise, unit: WeightUnit
) -> WorkSet:
    weight = None
    if ws.weight is not None and ws.weight_unit is not None:
        weight = convert(ws.weight, ws.weight_unit, unit)
    return WorkSet(
        set_id=ws.id,
        session_id=session.id,
        exercise_id=we.exercise_id,
        exercise_position=we.position,
        position=ws.position,
        started_at=session.started_at,
        weight=weight,
        raw_weight=ws.weight,
        raw_unit=ws.weight_unit,
        reps=ws.reps,
        set_type=ws.set_type,
        tracking_method=exercise.tracking_method,
        movement_pattern=exercise.movement_pattern,
    )


@dataclass(frozen=True)
class MuscleLink:
    muscle_slug: str
    muscle_name: str
    role: MuscleRole


def load_muscle_links(db: Session, exercise_ids: Sequence[int]) -> dict[int, list[MuscleLink]]:
    if not exercise_ids:
        return {}
    rows = db.execute(
        select(ExerciseMuscle.exercise_id, MuscleGroup.slug, MuscleGroup.name, ExerciseMuscle.role)
        .join(MuscleGroup, ExerciseMuscle.muscle_group_id == MuscleGroup.id)
        .where(ExerciseMuscle.exercise_id.in_(set(exercise_ids)))
    )
    links: dict[int, list[MuscleLink]] = {}
    for exercise_id, slug, name, role in rows:
        links.setdefault(exercise_id, []).append(MuscleLink(slug, name, role))
    return links


def first_session_start(db: Session, user_id: int) -> datetime | None:
    return db.scalar(
        select(WorkoutSession.started_at)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == WorkoutStatus.COMPLETED)
        .order_by(WorkoutSession.started_at)
        .limit(1)
    )


def completed_session_starts(db: Session, user_id: int, since: datetime | None = None) -> list[datetime]:
    query = select(WorkoutSession.started_at).where(
        WorkoutSession.user_id == user_id, WorkoutSession.status == WorkoutStatus.COMPLETED
    )
    if since is not None:
        query = query.where(WorkoutSession.started_at >= since)
    return list(db.scalars(query.order_by(WorkoutSession.started_at)))
