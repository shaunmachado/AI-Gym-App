"""Training volume: weight x reps, summed.

Volume is only meaningful for exercises where the logged weight is external load
(`weight_reps` and `weighted_bodyweight`); sets without a weight add 0.
"""

from collections.abc import Iterable
from decimal import Decimal


def set_volume(weight: Decimal | int | float | None, reps: int | None) -> Decimal:
    if weight is None or reps is None:
        return Decimal(0)
    return Decimal(str(weight)) * reps


def session_volume(sets: Iterable[tuple[Decimal | int | float | None, int | None]]) -> Decimal:
    """Sum of weight x reps over (weight, reps) pairs."""
    return sum((set_volume(w, r) for w, r in sets), Decimal(0))
