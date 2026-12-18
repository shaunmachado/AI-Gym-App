"""Exercise library: muscle groups, exercises and per-user exercise preferences."""

from __future__ import annotations

from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, str_enum
from app.models.enums import (
    BodyRegion,
    Difficulty,
    ExerciseCategory,
    ExercisePreferenceStatus,
    Mechanics,
    MovementPattern,
    MuscleRole,
    TrackingMethod,
    WeightUnit,
)

if TYPE_CHECKING:
    from app.models.user import User


# Symmetric "this exercise can replace that one" links (stored once per direction).
exercise_alternatives = Table(
    "exercise_alternatives",
    Base.metadata,
    Column("exercise_id", ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True),
    Column("alternative_id", ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True),
    CheckConstraint("exercise_id <> alternative_id", name="not_self"),
)


class MuscleGroup(Base):
    __tablename__ = "muscle_groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    region: Mapped[BodyRegion] = mapped_column(str_enum(BodyRegion, 16))


class Exercise(TimestampMixin, Base):
    """A global exercise (`owner_user_id IS NULL`) or a user's custom exercise."""

    __tablename__ = "exercises"
    __table_args__ = (
        UniqueConstraint("owner_user_id", "slug"),
        # Postgres treats NULLs as distinct, so global slugs need their own unique index.
        Index("uq_exercises_global_slug", "slug", unique=True, postgresql_where=text("owner_user_id IS NULL")),
        Index("ix_exercises_name_lower", func.lower(text("name"))),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    slug: Mapped[str] = mapped_column(String(120))
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[ExerciseCategory] = mapped_column(str_enum(ExerciseCategory), index=True)
    equipment: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    movement_pattern: Mapped[MovementPattern] = mapped_column(str_enum(MovementPattern), index=True)
    mechanics: Mapped[Mechanics] = mapped_column(str_enum(Mechanics, 16))
    difficulty: Mapped[Difficulty] = mapped_column(
        str_enum(Difficulty, 16), default=Difficulty.BEGINNER, server_default=Difficulty.BEGINNER.value
    )
    tracking_method: Mapped[TrackingMethod] = mapped_column(
        str_enum(TrackingMethod), default=TrackingMethod.WEIGHT_REPS, server_default=TrackingMethod.WEIGHT_REPS.value
    )
    instructions: Mapped[str | None] = mapped_column(Text)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    muscles: Mapped[list[ExerciseMuscle]] = relationship(back_populates="exercise", cascade="all, delete-orphan")
    alternatives: Mapped[list[Exercise]] = relationship(
        secondary=exercise_alternatives,
        primaryjoin=lambda: Exercise.id == exercise_alternatives.c.exercise_id,
        secondaryjoin=lambda: Exercise.id == exercise_alternatives.c.alternative_id,
    )


class ExerciseMuscle(Base):
    """Links an exercise to the muscles it trains.

    `primary` muscles count as direct volume; `secondary` muscles as indirect volume
    (the weighting is defined by the analytics engine in Phase 5).
    """

    __tablename__ = "exercise_muscles"

    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True)
    muscle_group_id: Mapped[int] = mapped_column(
        ForeignKey("muscle_groups.id", ondelete="RESTRICT"), primary_key=True, index=True
    )
    role: Mapped[MuscleRole] = mapped_column(str_enum(MuscleRole, 16))

    exercise: Mapped[Exercise] = relationship(back_populates="muscles")
    muscle_group: Mapped[MuscleGroup] = relationship()


class ExercisePreference(TimestampMixin, Base):
    """A user's preference and progression parameters for one exercise."""

    __tablename__ = "exercise_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", "exercise_id"),
        CheckConstraint("rep_min IS NULL OR rep_max IS NULL OR rep_min <= rep_max", name="rep_range_order"),
        CheckConstraint("weight_increment IS NULL OR weight_increment > 0", name="increment_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercises.id", ondelete="CASCADE"))
    status: Mapped[ExercisePreferenceStatus] = mapped_column(
        str_enum(ExercisePreferenceStatus, 16),
        default=ExercisePreferenceStatus.NEUTRAL,
        server_default=ExercisePreferenceStatus.NEUTRAL.value,
    )
    target_sets: Mapped[int | None] = mapped_column(Integer)
    rep_min: Mapped[int | None] = mapped_column(Integer)
    rep_max: Mapped[int | None] = mapped_column(Integer)
    rest_seconds: Mapped[int | None] = mapped_column(Integer)
    weight_increment: Mapped[Decimal | None] = mapped_column(Numeric(6, 3))
    weight_unit: Mapped[WeightUnit | None] = mapped_column(str_enum(WeightUnit, 8))
    notes: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(back_populates="exercise_preferences")
    exercise: Mapped[Exercise] = relationship()
