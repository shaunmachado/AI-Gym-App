"""Queries for foods, the food log and targets.

A user sees shared Open Food Facts foods (no owner) and their own custom foods and recipes;
archived foods are hidden from search and barcode lookup.
"""

from collections.abc import Collection
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Select, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Food, FoodLogEntry, NutritionTarget, Recipe, SavedFood
from app.models.enums import FoodSource
from app.models.nutrition import NUTRIENTS

# Ids are 32-bit integers in the database. A request can carry a larger number, which
# PostgreSQL refuses to compare with an id column, so it is treated as an id of no row.
MAX_ID = 2**31 - 1


def is_id(value: int) -> bool:
    return 0 < value <= MAX_ID


def visible_to(user_id: int) -> ColumnElement[bool]:
    return or_(Food.owner_user_id.is_(None), Food.owner_user_id == user_id)


def get_visible_food(db: Session, user_id: int, food_id: int) -> Food | None:
    if not is_id(food_id):
        return None
    return db.scalar(select(Food).where(Food.id == food_id, visible_to(user_id), Food.archived_at.is_(None)))


def visible_foods(db: Session, user_id: int, food_ids: Collection[int]) -> dict[int, Food]:
    """The foods with these ids that the user owns or shares, archived ones included, by id."""
    ids = {i for i in food_ids if is_id(i)}
    if not ids:
        return {}
    return {f.id: f for f in db.scalars(select(Food).where(Food.id.in_(ids), visible_to(user_id)))}


def get_custom_food(db: Session, user_id: int, food_id: int) -> Food | None:
    """One of the user's hand-entered foods. A recipe's food is not one: it changes through its recipe."""
    if not is_id(food_id):
        return None
    return db.scalar(
        select(Food).where(
            Food.id == food_id,
            Food.owner_user_id == user_id,
            Food.source == FoodSource.CUSTOM,
            Food.archived_at.is_(None),
        )
    )


def custom_food_by_barcode(db: Session, user_id: int, barcode: str, *, include_archived: bool = False) -> Food | None:
    stmt = select(Food).where(Food.owner_user_id == user_id, Food.barcode == barcode)
    if not include_archived:
        stmt = stmt.where(Food.archived_at.is_(None))
    return db.scalar(stmt)


def shared_food_by_barcode(db: Session, barcode: str) -> Food | None:
    return db.scalar(select(Food).where(Food.owner_user_id.is_(None), Food.barcode == barcode))


def upsert_shared_food(db: Session, values: dict[str, Any], fetched_at: datetime) -> int:
    """Insert or refresh the cached Open Food Facts row for a barcode; returns its id.

    ON CONFLICT on the partial unique index makes two concurrent lookups of the same new
    barcode safe: the second one updates the row the first inserted.
    """
    row = {**values, "owner_user_id": None, "source": FoodSource.OPEN_FOOD_FACTS, "fetched_at": fetched_at}
    stmt = insert(Food).values(**row)
    updates = {key: stmt.excluded[key] for key in row if key not in {"barcode", "owner_user_id", "source"}}
    stmt = stmt.on_conflict_do_update(
        index_elements=[Food.barcode],
        index_where=Food.owner_user_id.is_(None),
        set_={**updates, "updated_at": func.now()},
    ).returning(Food.id)
    return db.scalar(stmt)


def _matches(query: str) -> ColumnElement[bool]:
    pattern = f"%{_escape_like(query)}%"
    return or_(Food.name.ilike(pattern, escape="\\"), Food.brand.ilike(pattern, escape="\\"))


def search_foods(db: Session, user_id: int, query: str, limit: int) -> list[Food]:
    # The user's own foods first, then names that start with the query, then alphabetical.
    starts = Food.name.ilike(f"{_escape_like(query)}%", escape="\\")
    stmt = (
        select(Food)
        .where(visible_to(user_id), Food.archived_at.is_(None), _matches(query))
        .order_by(Food.owner_user_id.is_(None), starts.desc(), func.lower(Food.name), Food.id)
        .limit(limit)
    )
    return list(db.scalars(stmt))


def _by_name(db: Session, stmt: Select[tuple[Food]], query: str, limit: int) -> list[Food]:
    """The foods of a library list by name, narrowed to a name or brand match when there is a query."""
    stmt = stmt.where(Food.archived_at.is_(None))
    if query:
        stmt = stmt.where(_matches(query))
    return list(db.scalars(stmt.order_by(func.lower(Food.name), Food.id).limit(limit)))


def own_foods(db: Session, user_id: int, source: FoodSource, query: str, limit: int) -> list[Food]:
    """The user's hand-entered foods, or their recipes as foods, depending on `source`."""
    stmt = select(Food).where(Food.owner_user_id == user_id, Food.source == source)
    return _by_name(db, stmt, query, limit)


def saved_foods(db: Session, user_id: int, query: str, limit: int) -> list[Food]:
    """The foods the user starred."""
    stmt = (
        select(Food)
        .join(SavedFood, SavedFood.food_id == Food.id)
        .where(SavedFood.user_id == user_id, visible_to(user_id))
    )
    return _by_name(db, stmt, query, limit)


def saved_food_ids(db: Session, user_id: int, food_ids: Collection[int]) -> set[int]:
    """Which of these foods the user starred."""
    if not food_ids:
        return set()
    stmt = select(SavedFood.food_id).where(SavedFood.user_id == user_id, SavedFood.food_id.in_(food_ids))
    return set(db.scalars(stmt))


def recipe_ids_by_food(db: Session, user_id: int, food_ids: Collection[int]) -> dict[int, int]:
    """{food id: recipe id} for those of these foods that are the user's recipes."""
    if not food_ids:
        return {}
    stmt = select(Recipe.food_id, Recipe.id).where(Recipe.user_id == user_id, Recipe.food_id.in_(food_ids))
    return {food_id: recipe_id for food_id, recipe_id in db.execute(stmt)}


def save_food(db: Session, user_id: int, food_id: int) -> None:
    """Star a food. ON CONFLICT makes a second star, also one racing the first, a no-op."""
    db.execute(insert(SavedFood).values(user_id=user_id, food_id=food_id).on_conflict_do_nothing())


def unsave_food(db: Session, user_id: int, food_id: int) -> None:
    if is_id(food_id):
        db.execute(delete(SavedFood).where(SavedFood.user_id == user_id, SavedFood.food_id == food_id))


def recent_foods(db: Session, user_id: int, limit: int) -> list[Food]:
    last_logged = (
        select(
            FoodLogEntry.food_id,
            func.max(FoodLogEntry.created_at).label("last_at"),
            func.max(FoodLogEntry.id).label("last_id"),
        )
        .where(FoodLogEntry.user_id == user_id, FoodLogEntry.food_id.is_not(None))
        .group_by(FoodLogEntry.food_id)
        .subquery()
    )
    stmt = (
        select(Food)
        .join(last_logged, last_logged.c.food_id == Food.id)
        .where(visible_to(user_id), Food.archived_at.is_(None))
        .order_by(last_logged.c.last_at.desc(), last_logged.c.last_id.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt))


def get_entry(db: Session, user_id: int, entry_id: int) -> FoodLogEntry | None:
    if not is_id(entry_id):
        return None
    return db.scalar(select(FoodLogEntry).where(FoodLogEntry.id == entry_id, FoodLogEntry.user_id == user_id))


def entries_on(db: Session, user_id: int, day: date) -> list[FoodLogEntry]:
    stmt = (
        select(FoodLogEntry)
        .where(FoodLogEntry.user_id == user_id, FoodLogEntry.eaten_on == day)
        .order_by(FoodLogEntry.created_at, FoodLogEntry.id)
    )
    return list(db.scalars(stmt))


def daily_totals(db: Session, user_id: int, start: date, end: date) -> dict[date, tuple[int, dict[str, Decimal]]]:
    """Per day with entries: (entry count, {nutrient: sum}). A nutrient no entry has sums to 0."""
    columns = [func.coalesce(func.sum(getattr(FoodLogEntry, n)), 0).label(n) for n in NUTRIENTS]
    stmt = (
        select(FoodLogEntry.eaten_on, func.count(FoodLogEntry.id), *columns)
        .where(FoodLogEntry.user_id == user_id, FoodLogEntry.eaten_on.between(start, end))
        .group_by(FoodLogEntry.eaten_on)
    )
    return {row[0]: (row[1], dict(zip(NUTRIENTS, row[2:], strict=True))) for row in db.execute(stmt)}


def upsert_targets(db: Session, user_id: int, values: dict[str, int | None]) -> None:
    """Insert or replace a user's targets in one statement.

    ON CONFLICT on the primary key makes two first saves at the same time safe: the second
    one updates the row the first inserted.
    """
    stmt = insert(NutritionTarget).values(user_id=user_id, **values)
    stmt = stmt.on_conflict_do_update(
        index_elements=[NutritionTarget.user_id], set_={**values, "updated_at": func.now()}
    )
    db.execute(stmt)


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
