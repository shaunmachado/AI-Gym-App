"""Saved foods, recipes and saved meals (the user's food library).

A recipe is materialised as a `Food` row (`source = 'recipe'`) so it can be searched, saved
and logged like any other food. Its ingredients snapshot the food values they were built
from, as log entries do, so a recipe only changes when it is saved again. Saved-meal items
are plain references: logging a saved meal uses each food's current values.
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import NutritionBasis, PortionUnit
from app.models.nutrition import Food, NutrientColumns


class SavedFood(CreatedAtMixin, Base):
    """A food the user starred, so it is one tap away when logging."""

    __tablename__ = "saved_foods"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), primary_key=True, index=True)


class Recipe(TimestampMixin, Base):
    __tablename__ = "recipes"
    __table_args__ = (
        CheckConstraint("servings > 0", name="servings_positive"),
        CheckConstraint("cooked_weight IS NULL OR cooked_weight > 0", name="cooked_weight_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # The loggable food this recipe is materialised as (name, per-100 values, serving size).
    # Archiving that food archives the recipe.
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), unique=True)
    servings: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    # Weight of the finished dish in grams, when the user weighed it. Otherwise the
    # ingredient amounts are added up.
    cooked_weight: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    notes: Mapped[str | None] = mapped_column(Text)

    food: Mapped[Food] = relationship()
    ingredients: Mapped[list[RecipeIngredient]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan", order_by="RecipeIngredient.position"
    )


class RecipeIngredient(NutrientColumns, Base):
    """One ingredient with a snapshot of its food and the nutrient totals for its amount."""

    __tablename__ = "recipe_ingredients"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("amount > 0", name="amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), index=True)
    food_id: Mapped[int | None] = mapped_column(ForeignKey("foods.id", ondelete="SET NULL"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    food_name: Mapped[str] = mapped_column(String(300))
    brand: Mapped[str | None] = mapped_column(String(200))
    basis: Mapped[NutritionBasis] = mapped_column(str_enum(NutritionBasis, 8))
    serving_size: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    quantity: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    quantity_unit: Mapped[PortionUnit] = mapped_column(str_enum(PortionUnit, 16))
    amount: Mapped[Decimal] = mapped_column(Numeric(9, 2))
    # Nutrient columns hold totals for this amount (not per 100).

    recipe: Mapped[Recipe] = relationship(back_populates="ingredients")
    food: Mapped[Food | None] = relationship()


class SavedMeal(TimestampMixin, Base):
    """A named group of foods and portions that is logged in one go."""

    __tablename__ = "saved_meals"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))

    items: Mapped[list[SavedMealItem]] = relationship(
        back_populates="saved_meal", cascade="all, delete-orphan", order_by="SavedMealItem.position"
    )


class SavedMealItem(Base):
    __tablename__ = "saved_meal_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="quantity_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    saved_meal_id: Mapped[int] = mapped_column(ForeignKey("saved_meals.id", ondelete="CASCADE"), index=True)
    food_id: Mapped[int] = mapped_column(ForeignKey("foods.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    quantity: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    quantity_unit: Mapped[PortionUnit] = mapped_column(str_enum(PortionUnit, 16))

    saved_meal: Mapped[SavedMeal] = relationship(back_populates="items")
    food: Mapped[Food] = relationship()
