"""Accounts, profiles, preferences, goals and refresh tokens."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import (
    FitnessGoal,
    IntensityPreference,
    LengthUnit,
    TrainingExperience,
    WeightUnit,
)

if TYPE_CHECKING:
    from app.models.exercise import ExercisePreference


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Stored lowercased by the service layer, so a plain unique index is case-insensitive.
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    hashed_password: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    profile: Mapped[UserProfile] = relationship(back_populates="user", cascade="all, delete-orphan", uselist=False)
    preferences: Mapped[UserPreferences] = relationship(
        back_populates="user", cascade="all, delete-orphan", uselist=False
    )
    goals: Mapped[list[UserGoal]] = relationship(
        back_populates="user", cascade="all, delete-orphan", order_by="UserGoal.started_at"
    )
    exercise_preferences: Mapped[list[ExercisePreference]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    refresh_tokens: Mapped[list[RefreshToken]] = relationship(back_populates="user", cascade="all, delete-orphan")


class UserProfile(TimestampMixin, Base):
    """Personal and physical information.

    Body values are stored in canonical metric units (kg, cm); `weight_unit` and
    `length_unit` are the user's display preferences.
    """

    __tablename__ = "user_profiles"
    __table_args__ = (
        CheckConstraint("body_fat_pct IS NULL OR (body_fat_pct >= 2 AND body_fat_pct <= 70)", name="body_fat_range"),
        CheckConstraint("height_cm IS NULL OR height_cm > 0", name="height_positive"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(100))
    date_of_birth: Mapped[date | None] = mapped_column(Date)
    height_cm: Mapped[Decimal | None] = mapped_column(Numeric(5, 1))
    current_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    target_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    body_fat_pct: Mapped[Decimal | None] = mapped_column(Numeric(4, 1))
    weight_unit: Mapped[WeightUnit] = mapped_column(
        str_enum(WeightUnit, 8), default=WeightUnit.LB, server_default=WeightUnit.LB.value
    )
    length_unit: Mapped[LengthUnit] = mapped_column(
        str_enum(LengthUnit, 8), default=LengthUnit.IN, server_default=LengthUnit.IN.value
    )
    training_experience: Mapped[TrainingExperience | None] = mapped_column(str_enum(TrainingExperience))
    # e.g. ["barbell", "dumbbell", "cable", "machine"]
    available_equipment: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    # ISO weekday numbers the user can train: 1 = Monday ... 7 = Sunday
    available_days: Mapped[list[int]] = mapped_column(JSONB, default=list, server_default="[]")
    limitations: Mapped[str | None] = mapped_column(Text)
    average_workout_minutes: Mapped[int | None] = mapped_column(Integer)

    user: Mapped[User] = relationship(back_populates="profile")


class UserPreferences(TimestampMixin, Base):
    """General training preferences. Per-exercise overrides live in `exercise_preferences`."""

    __tablename__ = "user_preferences"
    __table_args__ = (
        CheckConstraint(
            "preferred_rep_min IS NULL OR preferred_rep_max IS NULL OR preferred_rep_min <= preferred_rep_max",
            name="rep_range_order",
        ),
        CheckConstraint(
            "training_days_per_week IS NULL OR (training_days_per_week BETWEEN 1 AND 7)",
            name="days_per_week_range",
        ),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    preferred_split: Mapped[str | None] = mapped_column(String(100))
    training_days_per_week: Mapped[int | None] = mapped_column(Integer)
    priority_muscle_groups: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    preferred_rep_min: Mapped[int | None] = mapped_column(Integer)
    preferred_rep_max: Mapped[int | None] = mapped_column(Integer)
    preferred_sets_per_exercise: Mapped[int | None] = mapped_column(Integer)
    default_rest_seconds: Mapped[int | None] = mapped_column(Integer)
    intensity: Mapped[IntensityPreference | None] = mapped_column(str_enum(IntensityPreference))
    equipment_restrictions: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(back_populates="preferences")


class UserGoal(CreatedAtMixin, Base):
    """A fitness goal. Current goals have `ended_at IS NULL`; ended goals are kept as history."""

    __tablename__ = "user_goals"
    __table_args__ = (Index("ix_user_goals_user_current", "user_id", "ended_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    goal: Mapped[FitnessGoal] = mapped_column(str_enum(FitnessGoal))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(back_populates="goals")


class RefreshToken(CreatedAtMixin, Base):
    """A long-lived, opaque, single-use refresh token (only its SHA-256 hash is stored).

    Tokens issued from the same login share a `family_id`. Each refresh rotates the
    token; presenting an already-used token revokes the whole family, which limits
    the damage of a stolen token.
    """

    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    family_id: Mapped[str] = mapped_column(String(64), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship(back_populates="refresh_tokens")
