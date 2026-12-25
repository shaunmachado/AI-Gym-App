"""Body measurement requests and responses. Values are returned as numbers in the units they
were entered in (`weight_unit`, `length_unit`)."""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator

from app.models.enums import LengthUnit, WeightUnit
from app.schemas.common import ORMModel

MAX_CUSTOM_ENTRIES = 20


def _check_custom(value: dict[str, float] | None) -> dict[str, float] | None:
    if value is None:
        return None
    if len(value) > MAX_CUSTOM_ENTRIES:
        raise ValueError(f"at most {MAX_CUSTOM_ENTRIES} custom measurements")
    cleaned: dict[str, float] = {}
    for key, number in value.items():
        name = key.strip()
        if not 1 <= len(name) <= 50:
            raise ValueError("custom measurement names must be 1-50 characters")
        if not 0 <= number <= 10000:  # written this way round so that NaN, which compares false, is refused too
            raise ValueError("custom measurement values must be between 0 and 10000")
        cleaned[name] = number
    return cleaned


class _MeasurementFields(BaseModel):
    body_weight: Decimal | None = Field(default=None, gt=0, le=1500, decimal_places=2)
    weight_unit: WeightUnit | None = None
    body_fat_pct: Decimal | None = Field(default=None, ge=1, le=75, decimal_places=1)
    waist: Decimal | None = Field(default=None, gt=0, le=500, decimal_places=1)
    chest: Decimal | None = Field(default=None, gt=0, le=500, decimal_places=1)
    arm: Decimal | None = Field(default=None, gt=0, le=500, decimal_places=1)
    thigh: Decimal | None = Field(default=None, gt=0, le=500, decimal_places=1)
    length_unit: LengthUnit | None = None
    custom: dict[str, float] | None = None
    notes: str | None = Field(default=None, max_length=2000)

    _custom = field_validator("custom")(_check_custom)


class BodyMeasurementCreate(_MeasurementFields):
    """At least one measurement is required. Units default to the user's profile units."""

    measured_at: datetime | None = None  # defaults to now


class BodyMeasurementUpdate(_MeasurementFields):
    """Partial update: only fields present in the body change; send null to clear a value."""

    measured_at: datetime | None = None


class BodyMeasurementRead(ORMModel):
    id: int
    measured_at: datetime
    body_weight: float | None
    weight_unit: WeightUnit | None
    body_fat_pct: float | None
    waist: float | None
    chest: float | None
    arm: float | None
    thigh: float | None
    length_unit: LengthUnit | None
    custom: dict[str, float]
    notes: str | None
    created_at: datetime
