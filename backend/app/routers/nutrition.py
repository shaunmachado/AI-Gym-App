"""Calorie and macro tracking. See docs/nutrition-api.md for the contract."""

from collections.abc import Iterable
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.auth.dependencies import CurrentUser, DbSession
from app.models import Food, FoodLogEntry, NutritionTarget, User
from app.models.enums import FoodSource
from app.models.nutrition import NUTRIENTS
from app.schemas.nutrition import (
    DayLog,
    DaySummary,
    FoodCreate,
    FoodRead,
    FoodUpdate,
    LogDate,
    LogEntryCreate,
    LogEntryRead,
    LogEntryUpdate,
    MealTotals,
    Nutrients,
    NutritionSummary,
    Targets,
    TargetsIn,
)
from app.schemas.nutrition_library import FoodScope
from app.services import nutrition_service
from app.services.nutrition_service import FoodMarks
from app.services.open_food_facts import OpenFoodFactsClient, get_off_client

router = APIRouter(prefix="/nutrition", tags=["nutrition"])

OffClient = Annotated[OpenFoodFactsClient, Depends(get_off_client)]


# The functions without an underscore are shared with the food library's router.


def to_float(value: Decimal | None) -> float | None:
    return None if value is None else float(value)


def nutrients(source: object) -> Nutrients:
    """Nutrients from a model (attributes) or a dict of totals."""
    get = source.get if isinstance(source, dict) else lambda n: getattr(source, n)
    return Nutrients(**{n: to_float(get(n)) for n in NUTRIENTS})


def food_read(food: Food, marks: FoodMarks) -> FoodRead:
    return FoodRead(
        id=food.id,
        source=food.source,
        barcode=food.barcode,
        name=food.name,
        brand=food.brand,
        basis=food.basis,
        serving_size=to_float(food.serving_size),
        serving_label=food.serving_label,
        image_url=food.image_url,
        per_100=nutrients(food),
        is_custom=food.source == FoodSource.CUSTOM,
        complete=all(getattr(food, n) is not None for n in ("energy_kcal", "protein_g", "carbs_g", "fat_g")),
        is_saved=food.id in marks.saved,
        recipe_id=marks.recipe_ids.get(food.id),
        archived=food.archived_at is not None,
    )


def food_reads(db: Session, user: User, foods: Iterable[Food]) -> list[FoodRead]:
    """Foods with the user's stars and recipe ids, which are loaded once for the whole list."""
    foods = list(foods)
    marks = nutrition_service.food_marks(db, user, foods)
    return [food_read(food, marks) for food in foods]


def _one_food(db: Session, user: User, food: Food) -> FoodRead:
    return food_reads(db, user, [food])[0]


def entry_read(entry: FoodLogEntry) -> LogEntryRead:
    return LogEntryRead(
        id=entry.id,
        food_id=entry.food_id,
        eaten_on=entry.eaten_on,
        meal=entry.meal,
        food_name=entry.food_name,
        brand=entry.brand,
        basis=entry.basis,
        serving_size=to_float(entry.serving_size),
        quantity=float(entry.quantity),
        unit=entry.quantity_unit,
        amount=float(entry.amount),
        nutrients=nutrients(entry),
        per_100=nutrients(entry.per_100),
    )


def _targets(target: NutritionTarget | None) -> Targets:
    if target is None:
        return Targets()
    return Targets(
        energy_kcal=target.energy_kcal, protein_g=target.protein_g, carbs_g=target.carbs_g, fat_g=target.fat_g
    )


# --- Foods ---


@router.get(
    "/foods/barcode/{barcode}",
    responses={404: {"description": "No product for this code"}, 503: {"description": "Open Food Facts unavailable"}},
)
def lookup_barcode(
    barcode: Annotated[str, Path(max_length=32, description="6 to 14 digits (spaces are ignored)")],
    user: CurrentUser,
    db: DbSession,
    off: OffClient,
) -> FoodRead:
    """Find a food by barcode.

    The user's own custom food with the code wins; otherwise the product comes from Open Food
    Facts (cached for 30 days). 422 for a malformed code, 404 when no product exists, 503 when
    Open Food Facts is unreachable and nothing is cached.
    """
    return _one_food(db, user, nutrition_service.lookup_barcode(db, user, barcode, off))


@router.get("/foods")
def search_foods(
    user: CurrentUser,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=100, description="Name or brand")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    scope: Annotated[FoodScope, Query(description="all, saved, custom or recipes")] = FoodScope.ALL,
) -> list[FoodRead]:
    """Search the user's foods, their recipes and cached Open Food Facts foods by name or brand.

    Without `q`, returns the foods the user logged most recently. With a `scope` other than
    `all`, lists that part of the user's library by name, and `q` filters inside it.
    """
    return food_reads(db, user, nutrition_service.search_foods(db, user, q, limit, scope))


@router.post("/foods", status_code=status.HTTP_201_CREATED, responses={409: {"description": "Duplicate barcode"}})
def create_food(data: FoodCreate, user: CurrentUser, db: DbSession) -> FoodRead:
    """Add a custom food (private to the user). 409 if the user already has a food with the barcode."""
    return _one_food(db, user, nutrition_service.create_food(db, user, data))


@router.get("/foods/{food_id}")
def read_food(food_id: int, user: CurrentUser, db: DbSession) -> FoodRead:
    """One food the user can log: a shared food or one of their own foods or recipes, not archived."""
    return _one_food(db, user, nutrition_service.get_food(db, user, food_id))


@router.patch("/foods/{food_id}")
def update_food(food_id: int, changes: FoodUpdate, user: CurrentUser, db: DbSession) -> FoodRead:
    """Edit one of the user's custom foods. Past log entries keep their snapshot."""
    return _one_food(db, user, nutrition_service.update_food(db, user, food_id, changes))


@router.delete("/foods/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_food(food_id: int, user: CurrentUser, db: DbSession) -> Response:
    """Archive one of the user's custom foods: it leaves search and barcode lookup."""
    nutrition_service.archive_food(db, user, food_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/foods/{food_id}/saved")
def save_food(food_id: int, user: CurrentUser, db: DbSession) -> FoodRead:
    """Star a food the user can log, so it is listed with `scope=saved`. Starring it twice is fine."""
    return _one_food(db, user, nutrition_service.save_food(db, user, food_id))


@router.delete("/foods/{food_id}/saved", status_code=status.HTTP_204_NO_CONTENT)
def unsave_food(food_id: int, user: CurrentUser, db: DbSession) -> Response:
    """Remove the star. Also 204 for a food that is not starred, archived or unknown."""
    nutrition_service.unsave_food(db, user, food_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Food log ---


@router.get("/log")
def day_log(user: CurrentUser, db: DbSession, date: Annotated[LogDate, Query(description="YYYY-MM-DD")]) -> DayLog:
    """Everything the user logged on a day, with totals per meal and for the day."""
    day = nutrition_service.day_log(db, user, date)
    return DayLog(
        date=day.date,
        entries=[entry_read(e) for e in day.entries],
        meals=[MealTotals(meal=m.meal, nutrients=nutrients(m.nutrients), entry_count=m.entry_count) for m in day.meals],
        totals=nutrients(day.totals),
        targets=_targets(day.targets),
    )


@router.post("/log", status_code=status.HTTP_201_CREATED)
def create_entry(data: LogEntryCreate, user: CurrentUser, db: DbSession) -> LogEntryRead:
    """Log a portion of a food. Totals are worked out from the food's per-100 values and stored."""
    return entry_read(nutrition_service.create_entry(db, user, data))


@router.patch("/log/{entry_id}")
def update_entry(entry_id: int, changes: LogEntryUpdate, user: CurrentUser, db: DbSession) -> LogEntryRead:
    """Move an entry or change its portion; a new quantity recomputes the totals from its per-100 snapshot."""
    return entry_read(nutrition_service.update_entry(db, user, entry_id, changes))


@router.delete("/log/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: int, user: CurrentUser, db: DbSession) -> Response:
    nutrition_service.delete_entry(db, user, entry_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Summary and targets ---


@router.get("/summary")
def summary(
    user: CurrentUser,
    db: DbSession,
    days: Annotated[int, Query(ge=1, le=90)] = 7,
    end: Annotated[LogDate | None, Query(description="Last day of the range (default today, UTC)")] = None,
) -> NutritionSummary:
    """Daily totals over a range of days and averages over the days with entries."""
    result = nutrition_service.summary(db, user, days, end)
    return NutritionSummary(
        start=result.start,
        end=result.end,
        days=[DaySummary(date=d.date, totals=nutrients(d.totals), entry_count=d.entry_count) for d in result.days],
        logged_days=result.logged_days,
        averages=nutrients(result.averages),
        targets=_targets(result.targets),
    )


@router.get("/targets")
def read_targets(user: CurrentUser, db: DbSession) -> Targets:
    """Daily targets; every value is null until set."""
    return _targets(nutrition_service.get_targets(db, user))


@router.put("/targets")
def replace_targets(data: TargetsIn, user: CurrentUser, db: DbSession) -> Targets:
    """Replace the daily targets. Omitted values are cleared."""
    return _targets(nutrition_service.set_targets(db, user, data))
