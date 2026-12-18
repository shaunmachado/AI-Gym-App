"""Body measurements and recovery logs."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, CreatedAtMixin, str_enum
from app.models.enums import LengthUnit, WeightUnit


class BodyMeasurement(CreatedAtMixin, Base):
    """A dated set of body measurements, stored in the units they were entered in."""

    __tablename__ = "body_measurements"
    __table_args__ = (
        Index("ix_body_measurements_user_measured", "user_id", "measured_at"),
        CheckConstraint("body_weight IS NULL OR weight_unit IS NOT NULL", name="weight_has_unit"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    body_weight: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    weight_unit: Mapped[WeightUnit | None] = mapped_column(str_enum(WeightUnit, 8))
    body_fat_pct: Mapped[Decimal | None] = mapped_column(Numeric(4, 1))
    waist: Mapped[Decimal | None] = mapped_column(Numeric(5, 1))
    chest: Mapped[Decimal | None] = mapped_column(Numeric(5, 1))
    arm: Mapped[Decimal | None] = mapped_column(Numeric(5, 1))
    thigh: Mapped[Decimal | None] = mapped_column(Numeric(5, 1))
    length_unit: Mapped[LengthUnit | None] = mapped_column(str_enum(LengthUnit, 8))
    # Additional user-defined measurements, e.g. {"neck": 38.5, "calf": 40}
    custom: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    photo_path: Mapped[str | None] = mapped_column(String(500))
    notes: Mapped[str | None] = mapped_column(Text)


class RecoveryLog(CreatedAtMixin, Base):
    """Optional daily recovery inputs. Ratings are on a 1-5 scale."""

    __tablename__ = "recovery_logs"
    __table_args__ = (
        UniqueConstraint("user_id", "logged_on"),
        *(
            CheckConstraint(f"{col} IS NULL OR ({col} BETWEEN 1 AND 5)", name=f"{col}_range")
            for col in ("sleep_quality", "soreness", "energy", "stress", "motivation", "fatigue")
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    logged_on: Mapped[date] = mapped_column(Date)
    sleep_hours: Mapped[Decimal | None] = mapped_column(Numeric(3, 1))
    sleep_quality: Mapped[int | None] = mapped_column(Integer)
    soreness: Mapped[int | None] = mapped_column(Integer)
    energy: Mapped[int | None] = mapped_column(Integer)
    stress: Mapped[int | None] = mapped_column(Integer)
    motivation: Mapped[int | None] = mapped_column(Integer)
    fatigue: Mapped[int | None] = mapped_column(Integer)
    notes: Mapped[str | None] = mapped_column(Text)
