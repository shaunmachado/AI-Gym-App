"""Queries for workout sessions, their exercises and sets. Every lookup is limited to one user."""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Select, exists, func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session, selectinload

from app.models import User, WorkoutExercise, WorkoutSession, WorkoutSet, WorkoutTemplate
from app.models.enums import WorkoutStatus

ACTIVE_STATUSES = (WorkoutStatus.IN_PROGRESS, WorkoutStatus.PAUSED)


def _with_details(stmt: Select) -> Select:
    return stmt.options(
        selectinload(WorkoutSession.exercises).selectinload(WorkoutExercise.sets),
        selectinload(WorkoutSession.exercises).selectinload(WorkoutExercise.exercise),
    )


def get_session(db: Session, user_id: int, session_id: int) -> WorkoutSession | None:
    stmt = select(WorkoutSession).where(WorkoutSession.id == session_id, WorkoutSession.user_id == user_id)
    return db.scalar(_with_details(stmt))


def get_by_client_id(db: Session, user_id: int, client_id: uuid.UUID) -> WorkoutSession | None:
    stmt = select(WorkoutSession).where(WorkoutSession.user_id == user_id, WorkoutSession.client_id == client_id)
    return db.scalar(_with_details(stmt))


def get_active(db: Session, user_id: int) -> WorkoutSession | None:
    stmt = (
        select(WorkoutSession)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status.in_(ACTIVE_STATUSES))
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        .limit(1)
    )
    return db.scalar(_with_details(stmt))


def lock_user(db: Session, user_id: int) -> None:
    """Serialise session starts for one user so the one-active rule holds under concurrency."""
    db.execute(select(User.id).where(User.id == user_id).with_for_update())


def get_template(db: Session, user_id: int, template_id: int) -> WorkoutTemplate | None:
    stmt = (
        select(WorkoutTemplate)
        .where(WorkoutTemplate.id == template_id, WorkoutTemplate.user_id == user_id)
        .options(selectinload(WorkoutTemplate.exercises))
    )
    return db.scalar(stmt)


def get_workout_exercise(db: Session, user_id: int, workout_exercise_id: int) -> WorkoutExercise | None:
    stmt = (
        select(WorkoutExercise)
        .join(WorkoutSession)
        .where(WorkoutExercise.id == workout_exercise_id, WorkoutSession.user_id == user_id)
        .options(selectinload(WorkoutExercise.sets), selectinload(WorkoutExercise.exercise))
    )
    return db.scalar(stmt)


def get_set(db: Session, user_id: int, set_id: int) -> WorkoutSet | None:
    stmt = (
        select(WorkoutSet)
        .join(WorkoutExercise)
        .join(WorkoutSession)
        .where(WorkoutSet.id == set_id, WorkoutSession.user_id == user_id)
    )
    return db.scalar(stmt)


def search(
    db: Session,
    user_id: int,
    *,
    status: WorkoutStatus | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    exercise_id: int | None = None,
    template_id: int | None = None,
    query: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[Sequence[WorkoutSession], int]:
    conditions = [WorkoutSession.user_id == user_id]
    if status is not None:
        conditions.append(WorkoutSession.status == status)
    if date_from is not None:
        conditions.append(WorkoutSession.started_at >= date_from)
    if date_to is not None:
        conditions.append(WorkoutSession.started_at <= date_to)
    if template_id is not None:
        conditions.append(WorkoutSession.template_id == template_id)
    if query:
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        conditions.append(WorkoutSession.name.ilike(f"%{escaped}%", escape="\\"))
    if exercise_id is not None:
        conditions.append(
            exists().where(WorkoutExercise.session_id == WorkoutSession.id, WorkoutExercise.exercise_id == exercise_id)
        )
    total = db.scalar(select(func.count()).select_from(WorkoutSession).where(*conditions)) or 0
    stmt = (
        select(WorkoutSession)
        .where(*conditions)
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return db.scalars(_with_details(stmt)).all(), total


def latest_earlier_sessions(
    db: Session, user_id: int, exercise_ids: Sequence[int], before: datetime, exclude_session_id: int | None
) -> dict[int, WorkoutSession]:
    """For each exercise id, the user's most recent completed session started before `before`
    that contains it (sessions come with exercises and sets loaded)."""
    if not exercise_ids:
        return {}
    conditions = [
        WorkoutSession.user_id == user_id,
        WorkoutSession.status == WorkoutStatus.COMPLETED,
        WorkoutSession.started_at < before,
        WorkoutExercise.exercise_id.in_(set(exercise_ids)),
    ]
    if exclude_session_id is not None:
        conditions.append(WorkoutSession.id != exclude_session_id)
    rows = db.execute(
        select(WorkoutExercise.exercise_id, WorkoutSession.id)
        .join(WorkoutSession, WorkoutExercise.session_id == WorkoutSession.id)
        .where(*conditions)
        .ext(distinct_on(WorkoutExercise.exercise_id))
        .order_by(WorkoutExercise.exercise_id, WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
    ).all()
    session_ids = {session_id for _, session_id in rows}
    sessions = {
        s.id: s for s in db.scalars(_with_details(select(WorkoutSession).where(WorkoutSession.id.in_(session_ids))))
    }
    return {exercise_id: sessions[session_id] for exercise_id, session_id in rows}


def exercise_history(
    db: Session, user_id: int, exercise_id: int, *, limit: int, offset: int
) -> tuple[Sequence[WorkoutSession], int]:
    """Completed sessions containing the exercise, newest first."""
    conditions = [
        WorkoutSession.user_id == user_id,
        WorkoutSession.status == WorkoutStatus.COMPLETED,
        exists().where(WorkoutExercise.session_id == WorkoutSession.id, WorkoutExercise.exercise_id == exercise_id),
    ]
    total = db.scalar(select(func.count()).select_from(WorkoutSession).where(*conditions)) or 0
    stmt = (
        select(WorkoutSession)
        .where(*conditions)
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return db.scalars(_with_details(stmt)).all(), total


def completed_sessions(db: Session, user_id: int) -> Sequence[WorkoutSession]:
    stmt = (
        select(WorkoutSession)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == WorkoutStatus.COMPLETED)
        .order_by(WorkoutSession.started_at, WorkoutSession.id)
    )
    return db.scalars(_with_details(stmt)).all()
