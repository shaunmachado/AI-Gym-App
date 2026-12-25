"""Calorie and macro tracking: barcode lookup, foods, the food log, summaries and targets.

See docs/nutrition-api.md for the contract. Amounts are Decimals rounded to 0.01; log
entries store the food's per-100 values and the totals for the portion, so later edits to
the food never change them.
"""

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.analytics.ranges import utc_today, utcnow
from app.models import Food, FoodLogEntry, NutritionTarget, User
from app.models.enums import FoodSource, MealType, NutritionBasis, PortionUnit
from app.models.nutrition import NUTRIENTS
from app.repositories import nutrition_repository as repo
from app.schemas.nutrition import FoodCreate, FoodUpdate, LogEntryCreate, LogEntryUpdate, TargetsIn
from app.services.open_food_facts import OpenFoodFactsClient
from app.utils.errors import ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError

CACHE_MAX_AGE = timedelta(days=30)
MEAL_ORDER = list(MealType)
CENT = Decimal("0.01")
BARCODE_TAKEN = "You already have a food with this barcode"
# Largest value the Numeric(9, 2) total and amount columns hold.
MAX_STORED = Decimal("9999999.99")
_BARCODE = re.compile(r"^\d{6,14}$")


def _q(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def normalize_barcode(raw: str) -> str:
    """Strip spaces and dashes and check the code is 6 to 14 digits.

    12-digit UPC-A codes get a leading 0 (the EAN-13 form Open Food Facts uses), and a
    GTIN-14 with a leading 0 drops it, so the same product always has one cache key.
    """
    code = re.sub(r"[\s-]", "", raw)
    if not _BARCODE.match(code):
        raise UnprocessableError("A barcode is 6 to 14 digits")
    if len(code) == 12:
        return "0" + code
    if len(code) == 14 and code.startswith("0"):
        return code[1:]
    return code


def is_fresh(food: Food, now: datetime | None = None) -> bool:
    """Whether a cached Open Food Facts food was fetched within the cache window."""
    if food.fetched_at is None:
        return False
    return (now or utcnow()) - food.fetched_at < CACHE_MAX_AGE


# --- Foods ---


def lookup_barcode(db: Session, user: User, raw_barcode: str, off: OpenFoodFactsClient) -> Food:
    """The user's own custom food with the code, else the cached shared product (refreshed
    from Open Food Facts when older than 30 days). A stale copy is served when Open Food
    Facts is down or no longer has the product."""
    code = normalize_barcode(raw_barcode)
    custom = repo.custom_food_by_barcode(db, user.id, code)
    if custom is not None:
        return custom
    cached = repo.shared_food_by_barcode(db, code)
    now = utcnow()
    if cached is not None and is_fresh(cached, now):
        return cached
    try:
        product = off.fetch_product(code)
    except ServiceUnavailableError:
        if cached is not None:
            return cached
        raise
    if product is None:
        if cached is not None:
            return cached
        raise NotFoundError("No product found for this barcode. You can add it as a custom food.")
    values = {
        "barcode": code,
        "name": product.name,
        "brand": product.brand,
        "basis": product.basis,
        "serving_size": product.serving_size,
        "serving_label": product.serving_label,
        "image_url": product.image_url,
        **{n: product.nutrients.get(n) for n in NUTRIENTS},
    }
    food_id = repo.upsert_shared_food(db, values, now)
    db.commit()
    return db.get(Food, food_id, populate_existing=True)


def search_foods(db: Session, user: User, query: str | None, limit: int) -> list[Food]:
    query = (query or "").strip()
    if not query:
        return repo.recent_foods(db, user.id, limit)
    return repo.search_foods(db, user.id, query, limit)


def _custom_barcode(db: Session, user: User, raw: str | None, food_id: int | None = None) -> str | None:
    """Normalise a custom food's barcode and make sure the user has no other food with it."""
    if raw is None:
        return None
    code = normalize_barcode(raw)
    existing = repo.custom_food_by_barcode(db, user.id, code, include_archived=True)
    if existing is not None and existing.id != food_id:
        if existing.archived_at is None:
            raise ConflictError(BARCODE_TAKEN)
        existing.barcode = None  # an archived food gives up its barcode
        db.flush()
    return code


def _commit_food(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:  # a concurrent request saved a food with the same barcode
        db.rollback()
        raise ConflictError(BARCODE_TAKEN) from None


def create_food(db: Session, user: User, data: FoodCreate) -> Food:
    food = Food(
        owner_user_id=user.id,
        source=FoodSource.CUSTOM,
        barcode=_custom_barcode(db, user, data.barcode),
        name=data.name,
        brand=data.brand,
        basis=data.basis,
        serving_size=data.serving_size,
        serving_label=data.serving_label,
        **data.per_100.model_dump(),
    )
    db.add(food)
    _commit_food(db)
    db.refresh(food)
    return food


def get_custom_food(db: Session, user: User, food_id: int) -> Food:
    food = repo.get_custom_food(db, user.id, food_id)
    if food is None:
        raise NotFoundError("Food not found")
    return food


def update_food(db: Session, user: User, food_id: int, changes: FoodUpdate) -> Food:
    food = get_custom_food(db, user, food_id)
    data = changes.model_dump(exclude_unset=True)
    for required in ("name", "basis", "per_100"):
        if required in data and data[required] is None:
            raise UnprocessableError(f"{required} cannot be empty")
    if "barcode" in data:
        food.barcode = _custom_barcode(db, user, data.pop("barcode"), food.id)
    if "per_100" in data:
        data.pop("per_100")
        # per_100 is the whole label: nutrients left out of it are cleared.
        for nutrient, value in changes.per_100.model_dump().items():
            setattr(food, nutrient, value)
    for field, value in data.items():
        setattr(food, field, value)
    _commit_food(db)
    db.refresh(food)
    return food


def archive_food(db: Session, user: User, food_id: int) -> None:
    food = get_custom_food(db, user, food_id)
    food.archived_at = utcnow()
    db.commit()


# --- Food log ---


def _amount(quantity: Decimal, unit: PortionUnit, basis: NutritionBasis, serving_size: Decimal | None) -> Decimal:
    """The portion in the basis unit (g or ml)."""
    if unit == PortionUnit.SERVING:
        if serving_size is None:
            raise UnprocessableError("This food has no serving size; log it in grams or millilitres")
        amount = _q(quantity * serving_size)
    elif unit.value != basis.value:
        raise UnprocessableError(f"This food is measured in {basis.value}; log it in {basis.value} or servings")
    else:
        amount = _q(quantity)
    if amount <= 0:
        raise UnprocessableError("The portion is too small")
    if amount > MAX_STORED:
        raise UnprocessableError("The portion is too large")
    return amount


def _set_totals(entry: FoodLogEntry, amount: Decimal) -> None:
    """Work out each nutrient total for the portion from the entry's own per-100 snapshot."""
    for nutrient, per_100 in entry.per_100.items():
        total = None if per_100 is None else _q(per_100 * amount / 100)
        if total is not None and total > MAX_STORED:
            raise UnprocessableError("The portion is too large")
        setattr(entry, nutrient, total)


def get_entry(db: Session, user: User, entry_id: int) -> FoodLogEntry:
    entry = repo.get_entry(db, user.id, entry_id)
    if entry is None:
        raise NotFoundError("Log entry not found")
    return entry


def create_entry(db: Session, user: User, data: LogEntryCreate) -> FoodLogEntry:
    food = repo.get_visible_food(db, user.id, data.food_id)
    if food is None:
        raise NotFoundError("Food not found")
    if food.energy_kcal is None:
        raise UnprocessableError(
            "This food has no calorie information. Add it as a custom food with the values from its label."
        )
    amount = _amount(data.quantity, data.unit, food.basis, food.serving_size)
    entry = FoodLogEntry(
        user_id=user.id,
        food_id=food.id,
        eaten_on=data.eaten_on,
        meal=data.meal,
        food_name=food.name,
        brand=food.brand,
        basis=food.basis,
        serving_size=food.serving_size,
        quantity=data.quantity,
        quantity_unit=data.unit,
        amount=amount,
    )
    entry.per_100 = {n: getattr(food, n) for n in NUTRIENTS}
    _set_totals(entry, amount)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


def update_entry(db: Session, user: User, entry_id: int, changes: LogEntryUpdate) -> FoodLogEntry:
    entry = get_entry(db, user, entry_id)
    data = changes.model_dump(exclude_unset=True)
    for field in ("eaten_on", "meal", "quantity"):
        if field in data and data[field] is None:
            raise UnprocessableError(f"{field} cannot be empty")
    if "eaten_on" in data:
        entry.eaten_on = data["eaten_on"]
    if "meal" in data:
        entry.meal = data["meal"]
    if "quantity" in data:
        unit = data.get("unit") or entry.quantity_unit
        new_amount = _amount(data["quantity"], unit, entry.basis, entry.serving_size)
        # From the snapshot, not the stored totals: rescaling those would multiply their rounding.
        _set_totals(entry, new_amount)
        entry.quantity = data["quantity"]
        entry.quantity_unit = unit
        entry.amount = new_amount
    db.commit()
    db.refresh(entry)
    return entry


def delete_entry(db: Session, user: User, entry_id: int) -> None:
    db.delete(get_entry(db, user, entry_id))
    db.commit()


def _sum(entries: list[FoodLogEntry]) -> dict[str, Decimal]:
    return {n: sum((getattr(e, n) or Decimal(0) for e in entries), Decimal(0)) for n in NUTRIENTS}


@dataclass
class MealTotal:
    meal: MealType
    nutrients: dict[str, Decimal]
    entry_count: int


@dataclass
class Day:
    date: date
    entries: list[FoodLogEntry]
    meals: list[MealTotal]
    totals: dict[str, Decimal]
    targets: NutritionTarget | None


def day_log(db: Session, user: User, day: date) -> Day:
    entries = sorted(repo.entries_on(db, user.id, day), key=lambda e: MEAL_ORDER.index(e.meal))
    meals = []
    for meal in MEAL_ORDER:
        in_meal = [e for e in entries if e.meal == meal]
        meals.append(MealTotal(meal=meal, nutrients=_sum(in_meal), entry_count=len(in_meal)))
    return Day(date=day, entries=entries, meals=meals, totals=_sum(entries), targets=get_targets(db, user))


@dataclass
class DayTotal:
    date: date
    totals: dict[str, Decimal]
    entry_count: int


@dataclass
class Summary:
    start: date
    end: date
    days: list[DayTotal]
    logged_days: int
    averages: dict[str, Decimal | None]
    targets: NutritionTarget | None


def summary(db: Session, user: User, days: int, end: date | None = None) -> Summary:
    """Totals for each day in the range and averages over the days that have entries.

    `end` defaults to today in UTC. With no logged days the averages are null.
    """
    end = end or utc_today()
    start = end - timedelta(days=days - 1)
    found = repo.daily_totals(db, user.id, start, end)
    zero = {n: Decimal(0) for n in NUTRIENTS}
    rows = []
    for offset in range(days):
        day = start + timedelta(days=offset)
        count, totals = found.get(day, (0, zero))
        rows.append(DayTotal(date=day, totals=totals, entry_count=count))
    logged = [r for r in rows if r.entry_count > 0]
    averages: dict[str, Decimal | None] = {
        n: _q(sum((r.totals[n] for r in logged), Decimal(0)) / len(logged)) if logged else None for n in NUTRIENTS
    }
    return Summary(
        start=start,
        end=end,
        days=rows,
        logged_days=len(logged),
        averages=averages,
        targets=get_targets(db, user),
    )


# --- Targets ---


def get_targets(db: Session, user: User) -> NutritionTarget | None:
    return db.get(NutritionTarget, user.id)


def set_targets(db: Session, user: User, data: TargetsIn) -> NutritionTarget:
    repo.upsert_targets(db, user.id, data.model_dump())
    db.commit()
    return db.get(NutritionTarget, user.id, populate_existing=True)
