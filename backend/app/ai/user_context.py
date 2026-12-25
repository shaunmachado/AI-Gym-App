"""Compact, factual summaries of a user's own data for the AI coach's prompt.

Phase 6 will give the model tools to query data itself; until then the coach gets this
short block with each question. Numbers are computed here, so the model never has to add
up a food log, and it is told to use only what the block contains.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User
from app.models.enums import WeightUnit
from app.models.nutrition import FoodLogEntry, NutritionTarget

HISTORY_DAYS = 7
TOP_FOODS_DAYS = 14
TOP_FOODS = 5
FOOD_NAME_MAX = 80
KG_TO_LB = 2.20462


@dataclass(frozen=True)
class Macros:
    kcal: int
    protein_g: int
    carbs_g: int
    fat_g: int

    def render(self) -> str:
        return f"{self.kcal} kcal, protein {self.protein_g} g, carbs {self.carbs_g} g, fat {self.fat_g} g"


@dataclass(frozen=True)
class DayTotals:
    day: date
    entries: int
    totals: Macros | None  # None when nothing was logged that day


@dataclass(frozen=True)
class Targets:
    kcal: int | None
    protein_g: int | None
    carbs_g: int | None
    fat_g: int | None

    def render(self) -> str:
        def part(label: str, value: int | None, unit: str) -> str:
            return f"{label} {value} {unit}" if value is not None else f"{label} not set"

        return ", ".join(
            [
                f"{self.kcal} kcal" if self.kcal is not None else "calories not set",
                part("protein", self.protein_g, "g"),
                part("carbs", self.carbs_g, "g"),
                part("fat", self.fat_g, "g"),
            ]
        )


@dataclass(frozen=True)
class Profile:
    weight_kg: float | None = None
    target_weight_kg: float | None = None
    height_cm: float | None = None
    age: int | None = None
    body_fat_pct: float | None = None
    experience: str | None = None
    weight_unit: WeightUnit = WeightUnit.KG
    goals: list[str] = field(default_factory=list)  # primary goal first

    def has_data(self) -> bool:
        values = (self.weight_kg, self.target_weight_kg, self.height_cm, self.age, self.body_fat_pct, self.experience)
        return any(v is not None for v in values) or bool(self.goals)

    def _weight(self, kg: float) -> str:
        if self.weight_unit == WeightUnit.LB:
            return f"{kg:g} kg ({kg * KG_TO_LB:.1f} lb)"
        return f"{kg:g} kg"

    def render(self) -> str:
        parts = []
        if self.weight_kg is not None:
            parts.append(f"current weight {self._weight(self.weight_kg)}")
        if self.target_weight_kg is not None:
            parts.append(f"target weight {self._weight(self.target_weight_kg)}")
        if self.height_cm is not None:
            parts.append(f"height {self.height_cm:g} cm")
        if self.age is not None:
            parts.append(f"age {self.age}")
        if self.body_fat_pct is not None:
            parts.append(f"body fat {self.body_fat_pct:g}%")
        if self.experience:
            parts.append(f"training experience {self.experience}")
        if self.goals:
            parts.append("goals: " + ", ".join(self.goals))
        parts.append(f"prefers {self.weight_unit.value}")
        return "; ".join(parts)


@dataclass(frozen=True)
class NutritionContext:
    today: date
    profile: Profile | None
    targets: Targets | None
    today_totals: DayTotals
    days: list[DayTotals]  # the HISTORY_DAYS days before today, oldest first
    logged_days: int  # days in `days` with at least one entry
    averages: Macros | None  # per logged day in `days`; today is left out as it is not over
    top_foods: list[str]  # cleaned names, see _clean

    def protein_per_kg(self) -> float | None:
        if not self.averages or not self.profile or not self.profile.weight_kg:
            return None
        return round(self.averages.protein_g / self.profile.weight_kg, 1)

    def render(self) -> str:
        lines = [f"Today's date: {self.today.isoformat()}"]
        lines.append(f"Profile: {self.profile.render()}" if self.profile else "Profile: no details entered.")
        lines.append(f"Daily targets: {self.targets.render()}" if self.targets else "Daily targets: none set.")
        if self.today_totals.totals:
            lines.append(f"Today so far: {self.today_totals.totals.render()} ({_entries(self.today_totals.entries)})")
        else:
            lines.append("Today so far: no food logged yet.")

        start, end = self.days[0].day, self.days[-1].day
        lines.append(f"Previous {HISTORY_DAYS} days ({start.isoformat()} to {end.isoformat()}), oldest first:")
        for d in self.days:
            detail = f"{d.totals.render()} ({_entries(d.entries)})" if d.totals else "no food logged"
            lines.append(f"- {d.day.isoformat()}: {detail}")
        lines.append(f"Days with food logged in those {HISTORY_DAYS} days: {self.logged_days}")
        if self.averages:
            average = f"Average per logged day: {self.averages.render()}"
            per_kg = self.protein_per_kg()
            if per_kg is not None:
                average += f" (protein {per_kg} g per kg of body weight)"
            lines.append(average)
        if self.top_foods:
            # Quoted, so a name cannot pass for another field of this block.
            names = ", ".join(json.dumps(name, ensure_ascii=False) for name in self.top_foods)
            lines.append(f"Most-logged foods in the last {TOP_FOODS_DAYS} days: {names}")
        else:
            lines.append(f"Most-logged foods in the last {TOP_FOODS_DAYS} days: none.")
        return "\n".join(lines)


def _entries(n: int) -> str:
    return f"{n} entr{'y' if n == 1 else 'ies'}"


def _clean(text: str) -> str:
    """A food name made safe to print in the block: one short line that cannot close it.

    Names are typed by the user or come from a public product database, so they are not
    trusted: no angle brackets, no line breaks, and no room for a paragraph of instructions.
    """
    one_line = " ".join(text.replace("<", "").replace(">", "").split())
    return one_line[:FOOD_NAME_MAX].rstrip()


def _num(value: Decimal | None) -> float | None:
    return float(value) if value is not None else None


def _macros(kcal: float, protein: float, carbs: float, fat: float) -> Macros:
    def whole(x: float) -> int:  # half up; values are never negative
        return int(x + 0.5)

    return Macros(kcal=whole(kcal), protein_g=whole(protein), carbs_g=whole(carbs), fat_g=whole(fat))


def _profile(user: User, today: date) -> Profile | None:
    p = user.profile
    goals = sorted((g for g in user.goals if g.ended_at is None), key=lambda g: (not g.is_primary, g.started_at))
    goal_names = [g.goal.value.replace("_", " ") + (" (primary)" if g.is_primary else "") for g in goals]
    if p is None:
        profile = Profile(goals=goal_names)
    else:
        age = None
        if p.date_of_birth:
            dob = p.date_of_birth
            age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        profile = Profile(
            weight_kg=_num(p.current_weight_kg),
            target_weight_kg=_num(p.target_weight_kg),
            height_cm=_num(p.height_cm),
            age=age,
            body_fat_pct=_num(p.body_fat_pct),
            experience=p.training_experience.value if p.training_experience else None,
            weight_unit=p.weight_unit,
            goals=goal_names,
        )
    return profile if profile.has_data() else None


def build_nutrition_context(db: Session, user: User, today: date) -> NutritionContext | None:
    """The user's targets, recent food log and profile basics; None when there is nothing to say."""
    target = db.get(NutritionTarget, user.id)
    targets = None
    if target is not None:
        values = (target.energy_kcal, target.protein_g, target.carbs_g, target.fat_g)
        if any(v is not None for v in values):
            targets = Targets(*values)

    start = today - timedelta(days=HISTORY_DAYS)
    rows = db.execute(
        select(
            FoodLogEntry.eaten_on,
            func.count(),
            func.coalesce(func.sum(FoodLogEntry.energy_kcal), 0),
            func.coalesce(func.sum(FoodLogEntry.protein_g), 0),
            func.coalesce(func.sum(FoodLogEntry.carbs_g), 0),
            func.coalesce(func.sum(FoodLogEntry.fat_g), 0),
        )
        .where(FoodLogEntry.user_id == user.id, FoodLogEntry.eaten_on.between(start, today))
        .group_by(FoodLogEntry.eaten_on)
    ).all()
    sums = {day: (count, [float(v) for v in values]) for day, count, *values in rows}
    by_day = {day: DayTotals(day, count, _macros(*values)) for day, (count, values) in sums.items()}

    def day_totals(day: date) -> DayTotals:
        return by_day.get(day, DayTotals(day, 0, None))

    days = [day_totals(start + timedelta(days=i)) for i in range(HISTORY_DAYS)]
    # Average the unrounded day totals; today is left out because it is not over yet.
    logged = [sums[d.day][1] for d in days if d.day in sums]
    averages = _macros(*(sum(column) / len(logged) for column in zip(*logged, strict=True))) if logged else None

    top_foods = [
        _clean(name)
        for name in db.scalars(
            select(FoodLogEntry.food_name)
            .where(
                FoodLogEntry.user_id == user.id,
                FoodLogEntry.eaten_on.between(today - timedelta(days=TOP_FOODS_DAYS - 1), today),
            )
            .group_by(FoodLogEntry.food_name)
            .order_by(func.count().desc(), FoodLogEntry.food_name)
            .limit(TOP_FOODS)
        )
    ]

    profile = _profile(user, today)
    if targets is None and not by_day and not top_foods and profile is None:
        return None
    return NutritionContext(
        today=today,
        profile=profile,
        targets=targets,
        today_totals=day_totals(today),
        days=days,
        logged_days=len(logged),
        averages=averages,
        top_foods=top_foods,
    )
