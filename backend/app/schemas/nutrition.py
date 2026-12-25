"""Schemas for calorie and macro tracking. Inputs take Decimals; responses return floats."""

from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.enums import FoodSource, MealType, NutritionBasis, PortionUnit

# Every date the nutrition API accepts (422 outside it). Far from date.min and date.max, so
# date arithmetic on it, such as a summary's start, cannot overflow.
LogDate = Annotated[date, Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))]


class Nutrients(BaseModel):
    """Calories and macros. On a food these are per 100 g or ml; elsewhere they are totals."""

    energy_kcal: float | None = None
    protein_g: float | None = None
    carbs_g: float | None = None
    fat_g: float | None = None
    fiber_g: float | None = None
    sugar_g: float | None = None
    saturated_fat_g: float | None = None
    sodium_mg: float | None = None


class NutrientsIn(BaseModel):
    """Per-100 values entered by hand. Calories are required; the rest are optional."""

    energy_kcal: Decimal = Field(ge=0, le=900, decimal_places=2)  # pure fat is ~900 kcal / 100 g
    protein_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    carbs_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    fat_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    fiber_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    sugar_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    saturated_fat_g: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    sodium_mg: Decimal | None = Field(default=None, ge=0, le=100000, decimal_places=2)


BARCODE_PATTERN = r"^\d{6,14}$"  # EAN-8, EAN-13, UPC-A/E, GTIN-14


def _one_line(value: str | None) -> str | None:
    """Trim the text and collapse whitespace runs (newlines too) to one space; empty becomes None.

    Food text is shown in lists and goes into the AI coach's prompt, where a line break in a
    name could pass for a new line of data.
    """
    if value is None:
        return None
    return " ".join(value.split()) or None


def _food_name(value: str | None) -> str | None:
    """As `_one_line`, but a name with nothing left is an error (the column is NOT NULL)."""
    name = _one_line(value)
    if value is not None and name is None:
        raise ValueError("name cannot be empty")
    return name


class FoodRead(BaseModel):
    id: int
    source: FoodSource
    barcode: str | None
    name: str
    brand: str | None
    basis: NutritionBasis
    serving_size: float | None = Field(description="One serving in the basis unit (g or ml)")
    serving_label: str | None
    image_url: str | None
    per_100: Nutrients = Field(description="Nutrients per 100 g (or 100 ml when basis is ml)")
    is_custom: bool = Field(description="True for the user's own hand-entered food (editable)")
    complete: bool = Field(description="Calories, protein, carbs and fat are all known")
    is_saved: bool = Field(default=False, description="The user starred this food")
    recipe_id: int | None = Field(default=None, description="Set when the food is one of the user's recipes")
    archived: bool = Field(
        description="The food was deleted. Only ever true on the food of a recipe ingredient or a saved-meal item"
    )


class FoodCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    brand: str | None = Field(default=None, max_length=200)
    barcode: str | None = Field(default=None, pattern=BARCODE_PATTERN)
    basis: NutritionBasis = NutritionBasis.GRAM
    serving_size: Decimal | None = Field(default=None, gt=0, le=10000, decimal_places=2)
    serving_label: str | None = Field(default=None, max_length=100)
    per_100: NutrientsIn

    _clean_name = field_validator("name")(_food_name)
    _clean_text = field_validator("brand", "serving_label")(_one_line)


class FoodUpdate(BaseModel):
    """Partial update of a custom food. Omitted fields keep their values."""

    name: str | None = Field(default=None, min_length=1, max_length=300)
    brand: str | None = Field(default=None, max_length=200)
    barcode: str | None = Field(default=None, pattern=BARCODE_PATTERN)
    basis: NutritionBasis | None = None
    serving_size: Decimal | None = Field(default=None, gt=0, le=10000, decimal_places=2)
    serving_label: str | None = Field(default=None, max_length=100)
    per_100: NutrientsIn | None = None

    _clean_name = field_validator("name")(_food_name)
    _clean_text = field_validator("brand", "serving_label")(_one_line)


class LogEntryCreate(BaseModel):
    food_id: int
    eaten_on: LogDate
    meal: MealType
    quantity: Decimal = Field(gt=0, le=10000, decimal_places=2)
    unit: PortionUnit = Field(description="g, ml or serving; g/ml must match the food's basis")


class LogEntryUpdate(BaseModel):
    eaten_on: LogDate | None = None
    meal: MealType | None = None
    quantity: Decimal | None = Field(default=None, gt=0, le=10000, decimal_places=2)
    unit: PortionUnit | None = None

    @model_validator(mode="after")
    def _unit_needs_quantity(self) -> "LogEntryUpdate":
        if self.unit is not None and self.quantity is None:
            raise ValueError("Give quantity together with unit")
        return self


class LogEntryRead(BaseModel):
    id: int
    food_id: int | None
    eaten_on: date
    meal: MealType
    food_name: str
    brand: str | None
    basis: NutritionBasis
    serving_size: float | None
    quantity: float
    unit: PortionUnit
    amount: float = Field(description="The portion in the basis unit (g or ml)")
    nutrients: Nutrients = Field(description="Totals for this portion")
    per_100: Nutrients = Field(description="The food's per-100 values when it was logged")


class TargetsIn(BaseModel):
    energy_kcal: int | None = Field(default=None, ge=500, le=10000)
    protein_g: int | None = Field(default=None, ge=0, le=1000)
    carbs_g: int | None = Field(default=None, ge=0, le=2000)
    fat_g: int | None = Field(default=None, ge=0, le=1000)


class Targets(BaseModel):
    energy_kcal: int | None = None
    protein_g: int | None = None
    carbs_g: int | None = None
    fat_g: int | None = None


class MealTotals(BaseModel):
    meal: MealType
    nutrients: Nutrients
    entry_count: int


class DayLog(BaseModel):
    date: date
    entries: list[LogEntryRead] = Field(description="Ordered by meal (breakfast to snack), then time logged")
    meals: list[MealTotals] = Field(description="All four meals, in order, even when empty")
    totals: Nutrients = Field(description="Sum of the day; a nutrient is 0 when no entry has it")
    targets: Targets


class DaySummary(BaseModel):
    date: date
    totals: Nutrients
    entry_count: int


class NutritionSummary(BaseModel):
    start: date
    end: date
    days: list[DaySummary] = Field(description="Every day in the range, oldest first, including empty days")
    logged_days: int
    averages: Nutrients = Field(description="Average per logged day (days with no entries are left out)")
    targets: Targets
