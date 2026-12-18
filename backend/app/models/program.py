"""Workout programs, their versions, and the workout templates (training days) inside them."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import ScheduleType

if TYPE_CHECKING:
    from app.models.exercise import Exercise


class WorkoutProgram(TimestampMixin, Base):
    """A training program. Its structure lives in immutable-once-used `ProgramVersion`s;
    the current version is the one with the highest `version_number`."""

    __tablename__ = "workout_programs"
    __table_args__ = (
        # At most one active program per user.
        Index("uq_workout_programs_one_active", "user_id", unique=True, postgresql_where=text("is_active")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    schedule_type: Mapped[ScheduleType] = mapped_column(
        str_enum(ScheduleType, 16), default=ScheduleType.WEEKLY, server_default=ScheduleType.WEEKLY.value
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    versions: Mapped[list[ProgramVersion]] = relationship(
        back_populates="program", cascade="all, delete-orphan", order_by="ProgramVersion.version_number"
    )


class ProgramVersion(CreatedAtMixin, Base):
    __tablename__ = "program_versions"
    __table_args__ = (UniqueConstraint("program_id", "version_number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    program_id: Mapped[int] = mapped_column(ForeignKey("workout_programs.id", ondelete="CASCADE"))
    version_number: Mapped[int] = mapped_column(Integer)
    change_summary: Mapped[str | None] = mapped_column(Text)

    program: Mapped[WorkoutProgram] = relationship(back_populates="versions")
    templates: Mapped[list[WorkoutTemplate]] = relationship(
        back_populates="program_version", cascade="all, delete-orphan", order_by="WorkoutTemplate.position"
    )


class WorkoutTemplate(TimestampMixin, Base):
    """A reusable training day (e.g. "Push A"). It may belong to a program version or
    stand alone; `user_id` is always set so ownership checks need no joins."""

    __tablename__ = "workout_templates"
    __table_args__ = (CheckConstraint("day_of_week IS NULL OR (day_of_week BETWEEN 1 AND 7)", name="iso_weekday"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    program_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("program_versions.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Weekly schedules use day_of_week (ISO 1-7); rotating schedules use `position` order.
    day_of_week: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)

    program_version: Mapped[ProgramVersion | None] = relationship(back_populates="templates")
    exercises: Mapped[list[TemplateExercise]] = relationship(
        back_populates="template", cascade="all, delete-orphan", order_by="TemplateExercise.position"
    )


class TemplateExercise(Base):
    """A planned exercise inside a template, with its targets."""

    __tablename__ = "template_exercises"
    __table_args__ = (
        CheckConstraint("target_sets > 0", name="sets_positive"),
        CheckConstraint("rep_min IS NULL OR rep_max IS NULL OR rep_min <= rep_max", name="rep_range_order"),
        Index("ix_template_exercises_template_position", "template_id", "position"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    template_id: Mapped[int] = mapped_column(ForeignKey("workout_templates.id", ondelete="CASCADE"))
    # Checked at commit (deferred), not per statement: an exercise in use cannot be deleted on its own,
    # but deleting a user removes their custom exercises together with the workouts that use them.
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercises.id", ondelete="NO ACTION", deferrable=True, initially="DEFERRED"), index=True
    )
    position: Mapped[int] = mapped_column(Integer)
    target_sets: Mapped[int] = mapped_column(Integer, default=3, server_default="3")
    rep_min: Mapped[int | None] = mapped_column(Integer)
    rep_max: Mapped[int | None] = mapped_column(Integer)
    rest_seconds: Mapped[int | None] = mapped_column(Integer)
    # Exercises sharing a superset_group number within a template form a superset.
    superset_group: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)

    template: Mapped[WorkoutTemplate] = relationship(back_populates="exercises")
    exercise: Mapped[Exercise] = relationship()
