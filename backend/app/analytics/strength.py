"""Strength calculations: estimated one-rep max, averages, improvement and rep maxima.

Estimated 1RM uses the Epley formula, 1RM = W * (1 + R / 30), and is always an estimate.
It is only computed for weight-based exercises (tracking method `weight_reps`) and for sets
of 1 to 12 reps: above 12 reps the formula drifts badly, and for bodyweight, assisted or timed
exercises the logged weight is not the full load moved.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from app.models.enums import TrackingMethod

E1RM_MAX_REPS = 12
E1RM_TRACKING_METHODS = frozenset({TrackingMethod.WEIGHT_REPS})
# Exercises whose logged weight is external load, so heavier means harder.
WEIGHT_BASED_METHODS = frozenset({TrackingMethod.WEIGHT_REPS, TrackingMethod.WEIGHTED_BODYWEIGHT})


@dataclass(frozen=True)
class OneRepMaxEstimate:
    value: Decimal | None
    reliable: bool
    reason: str | None = None


def estimate_1rm(
    weight: Decimal | int | float | None,
    reps: int | None,
    tracking_method: TrackingMethod | str = TrackingMethod.WEIGHT_REPS,
) -> OneRepMaxEstimate:
    """Epley estimate. `value` is None (and `reliable` False) when the formula should not be used."""
    if TrackingMethod(tracking_method) not in E1RM_TRACKING_METHODS:
        return OneRepMaxEstimate(None, False, "not a weight-based exercise")
    if weight is None or reps is None or reps < 1 or Decimal(str(weight)) <= 0:
        return OneRepMaxEstimate(None, False, "needs a weight and at least 1 rep")
    if reps > E1RM_MAX_REPS:
        return OneRepMaxEstimate(None, False, f"more than {E1RM_MAX_REPS} reps")
    weight = Decimal(str(weight))
    if reps == 1:
        return OneRepMaxEstimate(weight, True)
    # W * (30 + R) / 30 equals W * (1 + R / 30) but divides last, so 180 x 10 is exactly 240.
    return OneRepMaxEstimate(weight * (30 + reps) / 30, True)


def epley_1rm(weight: Decimal | int | float, reps: int) -> Decimal | None:
    """Shortcut for weight-based exercises."""
    return estimate_1rm(weight, reps).value


def average(values: Iterable[Decimal | int]) -> Decimal | None:
    items = [Decimal(v) for v in values]
    return sum(items, Decimal(0)) / len(items) if items else None


def average_working_weight(weights: Iterable[Decimal | None]) -> Decimal | None:
    """Mean weight of working sets that have a weight."""
    return average(w for w in weights if w is not None)


def average_reps_per_set(reps: Iterable[int | None]) -> Decimal | None:
    return average(r for r in reps if r is not None)


def improvement_pct(first: Decimal | None, last: Decimal | None) -> Decimal | None:
    """Percentage change from `first` to `last`; None when there is no valid baseline."""
    if first is None or last is None or first <= 0:
        return None
    return (Decimal(last) - Decimal(first)) / Decimal(first) * 100


def max_reps_at_weight(sets: Iterable[tuple[Decimal | None, int | None]], weight: Decimal) -> int | None:
    """Most reps done in one set at exactly `weight` (sets are (weight, reps) pairs)."""
    reps = [r for w, r in sets if w is not None and r is not None and Decimal(w) == Decimal(weight)]
    return max(reps) if reps else None
