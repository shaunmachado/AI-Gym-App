"""Weight unit conversion. Sets keep the unit they were entered in; convert only for comparison or display."""

from decimal import ROUND_HALF_UP, Decimal

from app.models.enums import WeightUnit

KG_PER_LB = Decimal("0.45359237")  # exact by definition


def to_kg(value: Decimal | int | float, unit: WeightUnit | str) -> Decimal:
    value = Decimal(str(value))
    return value if WeightUnit(unit) == WeightUnit.KG else value * KG_PER_LB


def convert(value: Decimal | int | float, from_unit: WeightUnit | str, to_unit: WeightUnit | str) -> Decimal:
    """Convert a weight between units, without rounding."""
    kg = to_kg(value, from_unit)
    return kg if WeightUnit(to_unit) == WeightUnit.KG else kg / KG_PER_LB


def round_weight(value: Decimal, places: int = 2) -> Decimal:
    return value.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
