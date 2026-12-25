"""Calorie and macro tracking: barcode lookup, foods, the food log, summaries and targets.

See docs/nutrition-api.md for the contract. Amounts are Decimals rounded to 0.01; log
entries store the food's per-100 values and the totals for the portion, so later edits to
the food never change them.
"""

import re
from collections.abc import Iterable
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
from app.schemas.nutrition_library import FoodScope
from app.services.open_food_facts import OpenFoodFactsClient
from app.utils.errors import ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError

CACHE_MAX_AGE = timedelta(days=30)
MEAL_ORDER = list(MealType)
CENT = Decimal("0.01")
BARCODE_TAKEN = "You already have a food with this barcode"
FOOD_NOT_FOUND = "Food not found"
NO_CALORIES = "This food has no calorie information. Add it as a custom food with the values from its label."
# Largest value the Numeric(9, 2) total and amount columns hold.
MAX_STORED = Decimal("9999999.99")
_BARCODE = re.compile(r"^\d{6,14}$")


def round_cent(value: Decimal) -> Decimal:
    """Round half up to 0.01, the precision of every amount and nutrient value."""
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def check_text(*values: str | None) -> None:
    """422 for text with a NUL character: JSON can carry one, a PostgreSQL text column cannot."""
    if any(value is not None and "\x00" in value for value in values):
        raise UnprocessableError("Text cannot contain a NUL character")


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


def search_foods(
    db: Session, user: User, query: str | None, limit: int, scope: FoodScope = FoodScope.ALL
) -> list[Food]:
    """Search everything the user can log, or list one part of their library by name.

    Scope `all` without a query lists the foods the user logged most recently.
    """
    query = (query or "").strip()
    if "\x00" in query:  # no name has a NUL, and PostgreSQL refuses one in a pattern
        return []
    if scope == FoodScope.SAVED:
        return repo.saved_foods(db, user.id, query, limit)
    if scope == FoodScope.CUSTOM:
        return repo.own_foods(db, user.id, FoodSource.CUSTOM, query, limit)
    if scope == FoodScope.RECIPES:
        return repo.own_foods(db, user.id, FoodSource.RECIPE, query, limit)
    if not query:
        return repo.recent_foods(db, user.id, limit)
    return repo.search_foods(db, user.id, query, limit)


def get_food(db: Session, user: User, food_id: int) -> Food:
    """A food the user can log: a shared one or one of their own foods or recipes, not archived."""
    food = repo.get_visible_food(db, user.id, food_id)
    if food is None:
        raise NotFoundError(FOOD_NOT_FOUND)
    return food


@dataclass(frozen=True)
class FoodMarks:
    """What some foods are to one user: which ones they starred and which are their recipes."""

    saved: set[int]  # food ids
    recipe_ids: dict[int, int]  # food id to recipe id


def food_marks(db: Session, user: User, foods: Iterable[Food]) -> FoodMarks:
    """Stars and recipe ids for these foods, in two queries however many foods there are."""
    foods = list(foods)
    recipe_foods = {f.id for f in foods if f.source == FoodSource.RECIPE}
    return FoodMarks(
        saved=repo.saved_food_ids(db, user.id, {f.id for f in foods}),
        recipe_ids=repo.recipe_ids_by_food(db, user.id, recipe_foods),
    )


def save_food(db: Session, user: User, food_id: int) -> Food:
    """Star a food. Starring it again changes nothing."""
    food = get_food(db, user, food_id)
    try:
        repo.save_food(db, user.id, food.id)
        db.commit()
    except IntegrityError:  # the food's row went a moment ago, with its owner's account
        db.rollback()
        raise NotFoundError(FOOD_NOT_FOUND) from None
    return food


def unsave_food(db: Session, user: User, food_id: int) -> None:
    """Remove the star. A food that is archived, unknown or not starred is not an error."""
    repo.unsave_food(db, user.id, food_id)
    db.commit()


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
    check_text(data.name, data.brand, data.serving_label)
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
        raise NotFoundError(FOOD_NOT_FOUND)
    return food


def update_food(db: Session, user: User, food_id: int, changes: FoodUpdate) -> Food:
    food = get_custom_food(db, user, food_id)
    data = changes.model_dump(exclude_unset=True)
    for required in ("name", "basis", "per_100"):
        if required in data and data[required] is None:
            raise UnprocessableError(f"{required} cannot be empty")
    check_text(data.get("name"), data.get("brand"), data.get("serving_label"))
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


def portion_amount(
    quantity: Decimal, unit: PortionUnit, basis: NutritionBasis, serving_size: Decimal | None
) -> Decimal:
    """The portion in the basis unit (g or ml)."""
    if unit == PortionUnit.SERVING:
        if serving_size is None:
            raise UnprocessableError("This food has no serving size; log it in grams or millilitres")
        amount = round_cent(quantity * serving_size)
    elif unit.value != basis.value:
        raise UnprocessableError(f"This food is measured in {basis.value}; log it in {basis.value} or servings")
    else:
        amount = round_cent(quantity)
    if amount <= 0:
        raise UnprocessableError("The portion is too small")
    if amount > MAX_STORED:
        raise UnprocessableError("The portion is too large")
    return amount


def portion_totals(per_100: dict[str, Decimal | None], amount: Decimal) -> dict[str, Decimal | None]:
    """Each nutrient total for an amount, from per-100 values. A nutrient without a value stays None."""
    totals: dict[str, Decimal | None] = {}
    for nutrient, value in per_100.items():
        total = None if value is None else round_cent(value * amount / 100)
        if total is not None and total > MAX_STORED:
            raise UnprocessableError("The portion is too large")
        totals[nutrient] = total
    return totals


@dataclass(frozen=True)
class Portion:
    """A quantity of a food, worked out from the food as it is now.

    A log entry and a recipe ingredient both keep these values as their snapshot.
    """

    food: Food
    quantity: Decimal
    unit: PortionUnit
    amount: Decimal  # in the food's basis unit
    per_100: dict[str, Decimal | None]
    totals: dict[str, Decimal | None]


def measure(food: Food, quantity: Decimal, unit: PortionUnit) -> Portion:
    """Work out a portion of a food. 422 when the food has no calories or the unit does not fit it."""
    if food.energy_kcal is None:
        raise UnprocessableError(NO_CALORIES)
    amount = portion_amount(quantity, unit, food.basis, food.serving_size)
    per_100 = {n: getattr(food, n) for n in NUTRIENTS}
    return Portion(food, quantity, unit, amount, per_100, portion_totals(per_100, amount))


def loggable_portion(food: Food | None, quantity: Decimal, unit: PortionUnit) -> Portion:
    """The portion, if this much of the food can be logged right now.

    404 when the food is missing or archived, 422 when it has no calories or the unit does
    not fit. Logging a food, reading a saved meal and logging one all ask here, so they
    cannot disagree about what can be logged.
    """
    if food is None:
        raise NotFoundError(FOOD_NOT_FOUND)
    if food.archived_at is not None:
        raise NotFoundError("This recipe was deleted" if food.source == FoodSource.RECIPE else "This food was deleted")
    return measure(food, quantity, unit)


def new_entry(user: User, portion: Portion, eaten_on: date, meal: MealType) -> FoodLogEntry:
    """A log entry for a portion, not yet added to the session.

    It keeps the food's name, serving size and per-100 values and the totals for the
    portion, however the portion came to be logged.
    """
    food = portion.food
    entry = FoodLogEntry(
        user_id=user.id,
        food_id=food.id,
        eaten_on=eaten_on,
        meal=meal,
        food_name=food.name,
        brand=food.brand,
        basis=food.basis,
        serving_size=food.serving_size,
        quantity=portion.quantity,
        quantity_unit=portion.unit,
        amount=portion.amount,
        **portion.totals,
    )
    entry.per_100 = portion.per_100
    return entry


def _set_totals(entry: FoodLogEntry, amount: Decimal) -> None:
    """Work out each nutrient total for the portion from the entry's own per-100 snapshot."""
    for nutrient, total in portion_totals(entry.per_100, amount).items():
        setattr(entry, nutrient, total)


def get_entry(db: Session, user: User, entry_id: int) -> FoodLogEntry:
    entry = repo.get_entry(db, user.id, entry_id)
    if entry is None:
        raise NotFoundError("Log entry not found")
    return entry


def create_entry(db: Session, user: User, data: LogEntryCreate) -> FoodLogEntry:
    food = repo.get_visible_food(db, user.id, data.food_id)
    entry = new_entry(user, loggable_portion(food, data.quantity, data.unit), data.eaten_on, data.meal)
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
        new_amount = portion_amount(data["quantity"], unit, entry.basis, entry.serving_size)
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
        n: round_cent(sum((r.totals[n] for r in logged), Decimal(0)) / len(logged)) if logged else None
        for n in NUTRIENTS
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
