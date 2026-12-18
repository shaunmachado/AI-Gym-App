"""Workout sessions (what actually happened), their exercises, sets and personal records.

Sessions copy ("snapshot") the targets of the template they were started from, so
later template edits never change completed workout records.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import RecordType, SetType, WeightUnit, WorkoutStatus

if TYPE_CHECKING:
    from app.models.exercise import Exercise


class WorkoutSession(TimestampMixin, Base):
    __tablename__ = "workout_sessions"
    __table_args__ = (
        # Lets an offline client retry a submission without creating duplicates.
        UniqueConstraint("user_id", "client_id"),
        Index("ix_workout_sessions_user_started", "user_id", "started_at"),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ended_after_start"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    client_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    template_id: Mapped[int | None] = mapped_column(ForeignKey("workout_templates.id", ondelete="SET NULL"), index=True)
    program_version_id: Mapped[int | None] = mapped_column(ForeignKey("program_versions.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(120))  # snapshot of the template name
    status: Mapped[WorkoutStatus] = mapped_column(
        str_enum(WorkoutStatus, 16), default=WorkoutStatus.IN_PROGRESS, server_default=WorkoutStatus.IN_PROGRESS.value
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paused_seconds: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)

    exercises: Mapped[list[WorkoutExercise]] = relationship(
        back_populates="session", cascade="all, delete-orphan", order_by="WorkoutExercise.position"
    )


class WorkoutExercise(Base):
    """One exercise performed in a session. The same exercise may appear more than once."""

    __tablename__ = "workout_exercises"
    __table_args__ = (Index("ix_workout_exercises_session_position", "session_id", "position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("workout_sessions.id", ondelete="CASCADE"))
    # Checked at commit (deferred), not per statement: an exercise in use cannot be deleted on its own,
    # but deleting a user removes their custom exercises together with the workouts that use them.
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercises.id", ondelete="NO ACTION", deferrable=True, initially="DEFERRED"), index=True
    )
    template_exercise_id: Mapped[int | None] = mapped_column(ForeignKey("template_exercises.id", ondelete="SET NULL"))
    position: Mapped[int] = mapped_column(Integer)
    # Snapshot of the planned targets at the moment the session started.
    target_sets: Mapped[int | None] = mapped_column(Integer)
    rep_min: Mapped[int | None] = mapped_column(Integer)
    rep_max: Mapped[int | None] = mapped_column(Integer)
    rest_seconds: Mapped[int | None] = mapped_column(Integer)
    superset_group: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)

    session: Mapped[WorkoutSession] = relationship(back_populates="exercises")
    exercise: Mapped[Exercise] = relationship()
    sets: Mapped[list[WorkoutSet]] = relationship(
        back_populates="workout_exercise", cascade="all, delete-orphan", order_by="WorkoutSet.position"
    )


class WorkoutSet(CreatedAtMixin, Base):
    """A recorded set. Weight is stored exactly as entered, together with its unit,
    so a 185 lb set is never turned into 83.91 kg and back."""

    __tablename__ = "workout_sets"
    __table_args__ = (
        CheckConstraint("weight IS NULL OR weight >= 0", name="weight_non_negative"),
        CheckConstraint("reps IS NULL OR reps >= 0", name="reps_non_negative"),
        CheckConstraint("rir IS NULL OR (rir >= 0 AND rir <= 10)", name="rir_range"),
        CheckConstraint("rpe IS NULL OR (rpe >= 1 AND rpe <= 10)", name="rpe_range"),
        CheckConstraint("weight IS NULL OR weight_unit IS NOT NULL", name="weight_has_unit"),
        Index("ix_workout_sets_exercise_position", "workout_exercise_id", "position"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    workout_exercise_id: Mapped[int] = mapped_column(ForeignKey("workout_exercises.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    set_type: Mapped[SetType] = mapped_column(
        str_enum(SetType, 16), default=SetType.WORKING, server_default=SetType.WORKING.value
    )
    weight: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    weight_unit: Mapped[WeightUnit | None] = mapped_column(str_enum(WeightUnit, 8))
    reps: Mapped[int | None] = mapped_column(Integer)
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    distance_m: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    rir: Mapped[Decimal | None] = mapped_column(Numeric(3, 1))
    rpe: Mapped[Decimal | None] = mapped_column(Numeric(3, 1))
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)

    workout_exercise: Mapped[WorkoutExercise] = relationship(back_populates="sets")


class PersonalRecord(CreatedAtMixin, Base):
    __tablename__ = "personal_records"
    __table_args__ = (Index("ix_personal_records_user_exercise", "user_id", "exercise_id", "record_type"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id", ondelete="CASCADE"))
    workout_set_id: Mapped[int] = mapped_column(ForeignKey("workout_sets.id", ondelete="CASCADE"))
    record_type: Mapped[RecordType] = mapped_column(str_enum(RecordType))
    value: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    weight_unit: Mapped[WeightUnit | None] = mapped_column(str_enum(WeightUnit, 8))
    achieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
