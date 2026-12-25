"""Calorie and macro tracking: foods, the food log and daily targets.

Nutrients on a food are per 100 g (or per 100 ml for drinks, see `basis`). Log entries
snapshot the food's name, its per-100 values and the nutrient totals for the portion eaten,
so editing or deleting a food never changes past days, as with workout sessions.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Numeric, String, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import FoodSource, MealType, NutritionBasis, PortionUnit

# Nutrient columns shared by foods (per 100 g/ml) and log entries (for the portion eaten).
NUTRIENTS = ("energy_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "saturated_fat_g", "sodium_mg")


class NutrientColumns:
    energy_kcal: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    protein_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    carbs_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    fat_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    fiber_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    sugar_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    saturated_fat_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    sodium_mg: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))


class Per100Columns:
    """The food's per-100 values when an entry was logged, so a portion edit recomputes exactly."""

    per100_energy_kcal: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_protein_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_carbs_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_fat_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_fiber_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_sugar_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_saturated_fat_g: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))
    per100_sodium_mg: Mapped[Decimal | None] = mapped_column(Numeric(9, 2))

    @property
    def per_100(self) -> dict[str, Decimal | None]:
        return {n: getattr(self, f"per100_{n}") for n in NUTRIENTS}

    @per_100.setter
    def per_100(self, values: dict[str, Decimal | None]) -> None:
        for nutrient in NUTRIENTS:
            setattr(self, f"per100_{nutrient}", values.get(nutrient))


class Food(NutrientColumns, TimestampMixin, Base):
    __tablename__ = "foods"
    __table_args__ = (
        # One cached Open Food Facts product per barcode; one custom food per barcode per user.
        Index("uq_foods_global_barcode", "barcode", unique=True, postgresql_where=text("owner_user_id IS NULL")),
        UniqueConstraint("owner_user_id", "barcode"),
        Index("ix_foods_owner_name", "owner_user_id", "name"),
        # Open Food Facts foods are shared (no owner); custom foods and recipes belong to a user.
        CheckConstraint("(source = 'open_food_facts') = (owner_user_id IS NULL)", name="shared_foods_have_no_owner"),
        CheckConstraint("serving_size IS NULL OR serving_size > 0", name="serving_size_positive"),
        CheckConstraint(
            "COALESCE(energy_kcal, 0) >= 0 AND COALESCE(protein_g, 0) >= 0 AND COALESCE(carbs_g, 0) >= 0 "
            "AND COALESCE(fat_g, 0) >= 0 AND COALESCE(fiber_g, 0) >= 0 AND COALESCE(sugar_g, 0) >= 0 "
            "AND COALESCE(saturated_fat_g, 0) >= 0 AND COALESCE(sodium_mg, 0) >= 0",
            name="nutrients_non_negative",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    source: Mapped[FoodSource] = mapped_column(str_enum(FoodSource, 32))
    barcode: Mapped[str | None] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(300))
    brand: Mapped[str | None] = mapped_column(String(200))
    basis: Mapped[NutritionBasis] = mapped_column(
        str_enum(NutritionBasis, 8), default=NutritionBasis.GRAM, server_default=NutritionBasis.GRAM.value
    )
    # One serving, in the basis unit (g or ml), and how the label describes it, e.g. "1 bar (40 g)".
    serving_size: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    serving_label: Mapped[str | None] = mapped_column(String(100))
    image_url: Mapped[str | None] = mapped_column(String(1000))
    # When an Open Food Facts product was last fetched (refreshed after a while).
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FoodLogEntry(NutrientColumns, Per100Columns, CreatedAtMixin, Base):
    __tablename__ = "food_log_entries"
    __table_args__ = (
        Index("ix_food_log_entries_user_day", "user_id", "eaten_on"),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint("quantity_unit <> 'serving' OR serving_size IS NOT NULL", name="serving_has_size"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"), index=True)
    eaten_on: Mapped[date] = mapped_column(Date)
    meal: Mapped[MealType] = mapped_column(str_enum(MealType, 16))
    # Snapshot of the food when it was logged.
    food_name: Mapped[str] = mapped_column(String(300))
    brand: Mapped[str | None] = mapped_column(String(200))
    basis: Mapped[NutritionBasis] = mapped_column(str_enum(NutritionBasis, 8))
    serving_size: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    # What the user entered (e.g. 1.5 servings or 250 g) and the same portion in the basis unit.
    quantity: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    quantity_unit: Mapped[PortionUnit] = mapped_column(str_enum(PortionUnit, 16))
    amount: Mapped[Decimal] = mapped_column(Numeric(9, 2))
    # Nutrient columns hold totals for this portion; the per100_ columns hold the food's
    # per-100 values at the time, which the totals are worked out from.


class NutritionTarget(TimestampMixin, Base):
    """Daily calorie and macro targets. Any value may be left unset."""

    __tablename__ = "nutrition_targets"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    energy_kcal: Mapped[int | None]
    protein_g: Mapped[int | None]
    carbs_g: Mapped[int | None]
    fat_g: Mapped[int | None]
