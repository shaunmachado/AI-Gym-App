"""Helpers for the analytics and body tests: create users and workout history directly with the ORM
(the workout logging endpoints are built separately)."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User, WorkoutExercise, WorkoutSession, WorkoutSet
from app.models.enums import SetType, WeightUnit, WorkoutStatus
from tests.conftest import headers_for

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)  # a Tuesday


def at(month: int, day: int, hour: int = 18) -> datetime:
    return datetime(2026, month, day, hour, 0, tzinfo=UTC)


@dataclass
class S:
    """A set to log: weight (None for unweighted), reps, unit, set type and whether it was completed."""

    weight: float | None
    reps: int | None
    unit: str = "lb"
    type: SetType = SetType.WORKING
    done: bool = True


def make_user(client: TestClient, db: Session, email: str, unit: WeightUnit = WeightUnit.LB) -> tuple[dict, User]:
    headers = headers_for(client, email)
    user = db.scalar(select(User).where(User.email == email))
    assert user is not None
    user.profile.weight_unit = unit
    db.flush()
    return headers, user


def log_workout(
    db: Session,
    user: User,
    started_at: datetime,
    entries: list[tuple[int, list[S]]],
    status: WorkoutStatus = WorkoutStatus.COMPLETED,
) -> WorkoutSession:
    session = WorkoutSession(
        user_id=user.id,
        name="Workout",
        status=status,
        started_at=started_at,
        ended_at=started_at + timedelta(hours=1) if status == WorkoutStatus.COMPLETED else None,
    )
    for position, (exercise_id, sets) in enumerate(entries):
        exercise = WorkoutExercise(exercise_id=exercise_id, position=position)
        for set_position, s in enumerate(sets):
            exercise.sets.append(
                WorkoutSet(
                    position=set_position,
                    set_type=s.type,
                    weight=None if s.weight is None else Decimal(str(s.weight)),
                    weight_unit=None if s.weight is None else WeightUnit(s.unit),
                    reps=s.reps,
                    is_completed=s.done,
                )
            )
        session.exercises.append(exercise)
    db.add(session)
    db.flush()
    return session
