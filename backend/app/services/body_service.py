"""Body measurements: create, list, update and delete the user's own entries."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics.ranges import utcnow
from app.models import BodyMeasurement, User
from app.models.enums import LengthUnit, WeightUnit
from app.schemas.body import BodyMeasurementCreate, BodyMeasurementUpdate
from app.utils.errors import NotFoundError, UnprocessableError

LENGTH_FIELDS = ("waist", "chest", "arm", "thigh")
VALUE_FIELDS = ("body_weight", "body_fat_pct", *LENGTH_FIELDS)


def _profile_units(user: User) -> tuple[WeightUnit, LengthUnit]:
    if user.profile is None:
        return WeightUnit.LB, LengthUnit.IN
    return user.profile.weight_unit, user.profile.length_unit


def _normalize(user: User, m: BodyMeasurement) -> None:
    """Fill in default units, clear units that no longer apply, require at least one value."""
    weight_unit, length_unit = _profile_units(user)
    if m.body_weight is None:
        m.weight_unit = None
    elif m.weight_unit is None:
        m.weight_unit = weight_unit
    if all(getattr(m, f) is None for f in LENGTH_FIELDS):
        m.length_unit = None
    elif m.length_unit is None:
        m.length_unit = length_unit
    m.custom = m.custom or {}
    if all(getattr(m, f) is None for f in VALUE_FIELDS) and not m.custom:
        raise UnprocessableError("Enter at least one measurement")


def get_measurement(db: Session, user: User, measurement_id: int) -> BodyMeasurement:
    m = db.get(BodyMeasurement, measurement_id)
    if m is None or m.user_id != user.id:
        raise NotFoundError("Measurement not found")
    return m


def list_measurements(db: Session, user: User, limit: int, offset: int) -> tuple[list[BodyMeasurement], int]:
    where = BodyMeasurement.user_id == user.id
    total = db.scalar(select(func.count(BodyMeasurement.id)).where(where)) or 0
    items = db.scalars(
        select(BodyMeasurement)
        .where(where)
        .order_by(BodyMeasurement.measured_at.desc(), BodyMeasurement.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(items), total


def create_measurement(db: Session, user: User, data: BodyMeasurementCreate) -> BodyMeasurement:
    values = data.model_dump(exclude={"measured_at"})
    m = BodyMeasurement(user_id=user.id, measured_at=data.measured_at or utcnow(), **values)
    _normalize(user, m)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


def update_measurement(db: Session, user: User, measurement_id: int, changes: BodyMeasurementUpdate) -> BodyMeasurement:
    m = get_measurement(db, user, measurement_id)
    data = changes.model_dump(exclude_unset=True)
    if "measured_at" in data and data["measured_at"] is None:
        raise UnprocessableError("measured_at cannot be empty")
    for field, value in data.items():
        setattr(m, field, value if field != "custom" else (value or {}))
    _normalize(user, m)
    db.commit()
    db.refresh(m)
    return m


def delete_measurement(db: Session, user: User, measurement_id: int) -> None:
    db.delete(get_measurement(db, user, measurement_id))
    db.commit()
