"""Schemas for the food library: saved foods, recipes and saved meals."""

from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from pydantic import BaseModel, Field, field_validator

from app.models.enums import MealType, NutritionBasis, PortionUnit
from app.schemas.nutrition import FoodRead, LogDate, LogEntryRead, Nutrients, _food_name


class FoodScope(StrEnum):
    """Which foods `GET /foods` lists."""

    ALL = "all"  # the user's foods and recipes plus cached Open Food Facts foods
    SAVED = "saved"  # foods the user starred
    CUSTOM = "custom"  # the user's hand-entered foods
    RECIPES = "recipes"  # the user's recipes (as foods)


class PortionIn(BaseModel):
    """A food and how much of it: a recipe ingredient or a saved-meal item."""

    food_id: int
    quantity: Decimal = Field(gt=0, le=10000, decimal_places=2)
    unit: PortionUnit = Field(description="g, ml or serving; g/ml must match the food's basis")


class PortionRead(BaseModel):
    """A recipe ingredient or a saved-meal item."""

    id: int
    food_id: int | None
    food: FoodRead | None = Field(description="The food as it is now, archived or not; null when it no longer exists")
    food_name: str
    brand: str | None
    basis: NutritionBasis
    serving_size: float | None
    quantity: float
    unit: PortionUnit
    amount: float | None = Field(description="The portion in the basis unit; null when it cannot be worked out")
    nutrients: Nutrients = Field(description="Totals for this portion; all null when it cannot be worked out")
    available: bool = Field(
        description="Recipe ingredient: its food still exists and is not archived. "
        "Saved-meal item: it can be logged as entered right now."
    )


class RecipeWrite(BaseModel):
    """Create or replace a recipe. The ingredient list replaces the old one."""

    name: str = Field(min_length=1, max_length=300)
    servings: Decimal = Field(gt=0, le=1000, decimal_places=2, description="How many servings the recipe makes")
    cooked_weight: Decimal | None = Field(
        default=None, gt=0, le=100000, decimal_places=2, description="Weight of the finished dish in grams (optional)"
    )
    notes: str | None = Field(default=None, max_length=5000)
    ingredients: list[PortionIn] = Field(min_length=1, max_length=50)

    _clean_name = field_validator("name")(_food_name)

    @field_validator("notes")
    @classmethod
    def _strip_notes(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value is not None else None


class RecipeRead(BaseModel):
    id: int
    name: str
    servings: float
    cooked_weight: float | None = Field(description="As entered; null when the ingredient amounts are added up")
    total_weight: float = Field(description="Grams the per-100 values are based on")
    notes: str | None
    ingredients: list[PortionRead]
    totals: Nutrients = Field(description="The whole recipe")
    per_serving: Nutrients
    food: FoodRead = Field(description="The recipe as a loggable food (log it by serving or by grams)")
    updated_at: datetime


class SavedMealWrite(BaseModel):
    """Create or replace a saved meal. The item list replaces the old one."""

    name: str = Field(min_length=1, max_length=200)
    items: list[PortionIn] = Field(min_length=1, max_length=50)

    _clean_name = field_validator("name")(_food_name)


class SavedMealFromLog(BaseModel):
    """Save what was logged in one meal slot of a day as a reusable meal."""

    name: str = Field(min_length=1, max_length=200)
    eaten_on: LogDate
    meal: MealType

    _clean_name = field_validator("name")(_food_name)


class SavedMealRead(BaseModel):
    id: int
    name: str
    items: list[PortionRead] = Field(description="Worked out from each food's current values")
    totals: Nutrients = Field(description="Sum of the available items")
    updated_at: datetime


class LogSavedMeal(BaseModel):
    eaten_on: LogDate
    meal: MealType


class SkippedItem(BaseModel):
    food_name: str
    reason: str


class LogSavedMealResult(BaseModel):
    entries: list[LogEntryRead]
    skipped: list[SkippedItem] = Field(description="Items that could not be logged, with the reason")
