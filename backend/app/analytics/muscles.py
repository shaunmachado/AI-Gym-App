"""Muscle group volume and simple balance checks.

Rule (also in docs/architecture.md): every counted set is credited to the muscles of its
exercise. A muscle listed as `primary` for the exercise gets 1 direct set; a muscle listed as
`secondary` gets 1 indirect set, which is weighted 0.5. Weighted sets = direct + 0.5 x indirect.
Weekly figures are totals divided by the number of weeks in the window (days / 7).
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from decimal import Decimal

from app.analytics.data import MuscleLink
from app.models.enums import MovementPattern, MuscleRole

DIRECT_SET_WEIGHT = Decimal("1")
INDIRECT_SET_WEIGHT = Decimal("0.5")
EXCLUDED_MUSCLES = frozenset({"cardio"})  # the cardiovascular system is not a muscle group to balance

RULE_TEXT = (
    "Each completed working set counts as 1 direct set for the exercise's primary muscles and "
    "1 indirect set for its secondary muscles. Weighted sets = direct + 0.5 x indirect. "
    "Warm-up sets and unfinished workouts are not counted. Weekly averages divide by the "
    "number of weeks in the selected period."
)

PUSH_PATTERNS = frozenset({MovementPattern.HORIZONTAL_PUSH, MovementPattern.VERTICAL_PUSH})
PULL_PATTERNS = frozenset({MovementPattern.HORIZONTAL_PULL, MovementPattern.VERTICAL_PULL})
MIN_SETS_TO_COMPARE = 6


@dataclass
class MuscleTally:
    slug: str
    name: str
    direct_sets: int = 0
    indirect_sets: int = 0

    @property
    def weighted_sets(self) -> Decimal:
        return self.direct_sets * DIRECT_SET_WEIGHT + self.indirect_sets * INDIRECT_SET_WEIGHT


def tally_muscle_sets(exercise_ids: Iterable[int], links: dict[int, list[MuscleLink]]) -> dict[str, MuscleTally]:
    """Credit one set per exercise id in `exercise_ids` (one entry per counted set)."""
    tallies: dict[str, MuscleTally] = {}
    for exercise_id in exercise_ids:
        for link in links.get(exercise_id, []):
            if link.muscle_slug in EXCLUDED_MUSCLES:
                continue
            tally = tallies.setdefault(link.muscle_slug, MuscleTally(link.muscle_slug, link.muscle_name))
            if link.role == MuscleRole.PRIMARY:
                tally.direct_sets += 1
            else:
                tally.indirect_sets += 1
    return tallies


@dataclass
class BalanceCheck:
    key: str
    label: str
    left_label: str
    left_sets: Decimal
    right_label: str
    right_sets: Decimal
    ratio: Decimal | None
    healthy_range: tuple[Decimal, Decimal]
    status: str  # balanced | imbalanced | insufficient_data
    explanation: str
    flagged: bool = field(init=False)

    def __post_init__(self) -> None:
        self.flagged = self.status == "imbalanced"


def _fmt(value: Decimal) -> str:
    text = f"{value.quantize(Decimal('0.01')):f}".rstrip("0").rstrip(".")
    return text or "0"


def compare_balance(
    key: str,
    label: str,
    left_label: str,
    left: Decimal,
    right_label: str,
    right: Decimal,
    low: Decimal,
    high: Decimal,
    advice_left_heavy: str,
    advice_right_heavy: str,
) -> BalanceCheck:
    """Compare two set counts. The ratio is left / right; inside [low, high] counts as balanced."""
    left, right = Decimal(left), Decimal(right)
    ratio = left / right if right > 0 else None
    counts = f"{_fmt(left)} {left_label} vs {_fmt(right)} {right_label} sets"
    if left + right < MIN_SETS_TO_COMPARE:
        status = "insufficient_data"
        explanation = f"{counts}: not enough to compare yet (needs at least {MIN_SETS_TO_COMPARE} combined)."
    elif ratio is None or ratio > high:
        status = "imbalanced"
        shown = "no" if ratio is None else f"{_fmt(ratio)}x"
        explanation = f"{counts} ({shown} ratio, healthy range {_fmt(low)}-{_fmt(high)}). {advice_left_heavy}"
    elif ratio < low:
        status = "imbalanced"
        explanation = f"{counts} (ratio {_fmt(ratio)}, healthy range {_fmt(low)}-{_fmt(high)}). {advice_right_heavy}"
    else:
        status = "balanced"
        explanation = f"{counts} (ratio {_fmt(ratio)}), within the {_fmt(low)}-{_fmt(high)} range."
    return BalanceCheck(key, label, left_label, left, right_label, right, ratio, (low, high), status, explanation)


def balance_checks(push_sets: int, pull_sets: int, tallies: dict[str, MuscleTally]) -> list[BalanceCheck]:
    """Push vs pull (by movement pattern, counted sets) and two muscle pairs (weighted sets)."""

    def weighted(slug: str) -> Decimal:
        tally = tallies.get(slug)
        return tally.weighted_sets if tally else Decimal(0)

    return [
        compare_balance(
            "push_pull",
            "Push vs pull",
            "push",
            Decimal(push_sets),
            "pull",
            Decimal(pull_sets),
            Decimal("0.67"),
            Decimal("1.5"),
            "Pushing much more than pulling can leave the upper back and rear delts behind; add rows or pulldowns.",
            "Pulling much more than pushing; add some pressing work if chest and shoulder growth matter to you.",
        ),
        compare_balance(
            "quads_hamstrings",
            "Quads vs hamstrings",
            "quad",
            weighted("quads"),
            "hamstring",
            weighted("hamstrings"),
            Decimal("0.5"),
            Decimal("2"),
            "Hamstrings get much less work than quads; add leg curls or Romanian deadlifts.",
            "Quads get much less work than hamstrings; add squats, leg presses or leg extensions.",
        ),
        compare_balance(
            "biceps_triceps",
            "Biceps vs triceps",
            "biceps",
            weighted("biceps"),
            "triceps",
            weighted("triceps"),
            Decimal("0.5"),
            Decimal("2"),
            "Triceps get much less work than biceps; add pressing or triceps extensions.",
            "Biceps get much less work than triceps; add rows, pulldowns or curls.",
        ),
    ]
