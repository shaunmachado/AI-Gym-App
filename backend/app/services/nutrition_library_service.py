"""The food library: recipes and saved meals. See docs/nutrition-api.md for the contract.

A recipe is kept as a `Food` (source `recipe`) worked out from snapshots of its ingredients,
so it is searched, starred and logged like any other food and only changes when it is saved
again. A saved meal is a list of references: it is worked out from each food's current
values whenever it is read or logged. Stars are with the other food rules in nutrition_service.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.analytics.ranges import utcnow
from app.models import Food, FoodLogEntry, Recipe, RecipeIngredient, SavedMeal, SavedMealItem, User
from app.models.enums import FoodSource, NutritionBasis
from app.models.nutrition import NUTRIENTS, NutrientColumns
from app.repositories import nutrition_library_repository as repo
from app.repositories import nutrition_repository as food_repo
from app.schemas.nutrition import NutrientsIn
from app.schemas.nutrition_library import LogSavedMeal, PortionIn, RecipeWrite, SavedMealFromLog, SavedMealWrite
from app.services import nutrition_service
from app.services.nutrition_service import CENT, Portion, round_cent
from app.utils.errors import ConflictError, NotFoundError, UnprocessableError

SERVING_LABEL = "1 serving"
# The largest serving a hand-entered food may have (schemas.nutrition.FoodCreate), in grams.
MAX_SERVING = Decimal(10000)
# As many items as SavedMealWrite takes, so a meal saved from the log can be edited afterwards.
MAX_ITEMS = 50

Totals = dict[str, Decimal | None]


def add_up(portions: Iterable[Totals]) -> Totals:
    """Add nutrient totals. A nutrient none of them has stays None; otherwise a missing value counts as 0."""
    portions = list(portions)
    totals: Totals = {}
    for nutrient in NUTRIENTS:
        values = [p[nutrient] for p in portions if p[nutrient] is not None]
        totals[nutrient] = sum(values, Decimal(0)) if values else None
    return totals


def _nutrients(row: NutrientColumns) -> Totals:
    return {n: getattr(row, n) for n in NUTRIENTS}


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:  # a row this points at went while it was being saved (an account was deleted)
        db.rollback()
        raise ConflictError("This changed while it was being saved. Try again.") from None


# --- Recipes ---


@dataclass(frozen=True)
class RecipeView:
    """A recipe with the numbers that are worked out from its ingredient snapshots."""

    recipe: Recipe
    total_weight: Decimal  # grams the food's per-100 values are based on
    totals: Totals  # the whole recipe
    per_serving: Totals


def _whole_recipe(cooked_weight: Decimal | None, ingredients: list[RecipeIngredient]) -> tuple[Totals, Decimal]:
    """Nutrient totals and weight of the whole recipe. Without a cooked weight the ingredient
    amounts are added up, 1 ml counting as 1 g."""
    totals = add_up(_nutrients(i) for i in ingredients)
    return totals, cooked_weight or sum((i.amount for i in ingredients), Decimal(0))


def _recipe_view(recipe: Recipe) -> RecipeView:
    totals, total_weight = _whole_recipe(recipe.cooked_weight, recipe.ingredients)
    per_serving = {n: None if total is None else round_cent(total / recipe.servings) for n, total in totals.items()}
    return RecipeView(recipe=recipe, total_weight=total_weight, totals=totals, per_serving=per_serving)


def _get_recipe(db: Session, user: User, recipe_id: int, *, for_update: bool = False) -> Recipe:
    recipe = repo.get_recipe(db, user.id, recipe_id, for_update=for_update)
    if recipe is None:
        raise NotFoundError("Recipe not found")
    return recipe


def list_recipes(db: Session, user: User) -> list[RecipeView]:
    return [_recipe_view(r) for r in repo.list_recipes(db, user.id)]


def get_recipe(db: Session, user: User, recipe_id: int) -> RecipeView:
    return _recipe_view(_get_recipe(db, user, recipe_id))


def _ingredients(db: Session, user: User, recipe: Recipe, portions: list[PortionIn]) -> list[RecipeIngredient]:
    """New ingredient snapshots, from each food as it is now."""
    foods = food_repo.visible_foods(db, user.id, {p.food_id for p in portions})
    already_in = {i.food_id for i in recipe.ingredients}
    ingredients = []
    for position, item in enumerate(portions):
        if recipe.food_id is not None and item.food_id == recipe.food_id:
            raise UnprocessableError("A recipe cannot contain itself")
        food = foods.get(item.food_id)
        if food is not None and food.archived_at is not None and food.id in already_in:
            # Archived since the recipe was made: it can stay, with the values it was archived with.
            portion = nutrition_service.measure(food, item.quantity, item.unit)
        else:
            portion = nutrition_service.loggable_portion(food, item.quantity, item.unit)
        ingredients.append(
            RecipeIngredient(
                food=food,
                position=position,
                food_name=food.name,
                brand=food.brand,
                basis=food.basis,
                serving_size=food.serving_size,
                quantity=item.quantity,
                quantity_unit=item.unit,
                amount=portion.amount,
                **portion.totals,
            )
        )
    return ingredients


def _write(db: Session, user: User, recipe: Recipe, data: RecipeWrite) -> None:
    """Set the recipe, its ingredients and its food from the request.

    Everything is checked before anything is changed, so a refused save leaves the recipe as it was.
    """
    nutrition_service.check_text(data.name, data.notes)
    ingredients = _ingredients(db, user, recipe, data.ingredients)
    totals, total_weight = _whole_recipe(data.cooked_weight, ingredients)
    serving_size = round_cent(total_weight / data.servings)
    if serving_size < CENT:
        raise UnprocessableError("One serving would weigh less than 0.01 g. Lower the number of servings.")
    if serving_size > MAX_SERVING:
        raise UnprocessableError(f"One serving would weigh more than {MAX_SERVING} g. Raise the number of servings.")
    per_100 = {n: None if total is None else round_cent(total * 100 / total_weight) for n, total in totals.items()}
    try:
        NutrientsIn.model_validate(per_100)  # the limits of a hand-entered food hold for a recipe too
    except ValidationError:
        raise UnprocessableError(
            "The cooked weight is too low for these ingredients. Check the weight of the finished dish."
        ) from None

    food = recipe.food
    food.name = data.name
    food.serving_size = serving_size
    for nutrient, value in per_100.items():
        setattr(food, nutrient, value)
    recipe.servings = data.servings
    recipe.cooked_weight = data.cooked_weight
    recipe.notes = data.notes
    recipe.ingredients = ingredients


def create_recipe(db: Session, user: User, data: RecipeWrite) -> RecipeView:
    food = Food(owner_user_id=user.id, source=FoodSource.RECIPE, basis=NutritionBasis.GRAM, serving_label=SERVING_LABEL)
    recipe = Recipe(user_id=user.id, food=food)
    _write(db, user, recipe, data)
    db.add(recipe)
    _commit(db)
    return get_recipe(db, user, recipe.id)


def update_recipe(db: Session, user: User, recipe_id: int, data: RecipeWrite) -> RecipeView:
    """Replace the recipe. Its food row is updated in place: stars, saved meals and log entries point at it."""
    recipe = _get_recipe(db, user, recipe_id, for_update=True)
    _write(db, user, recipe, data)
    recipe.updated_at = utcnow()  # also when only the ingredients or the name changed
    _commit(db)
    return get_recipe(db, user, recipe.id)


def archive_recipe(db: Session, user: User, recipe_id: int) -> None:
    """Archive the recipe's food, which hides the recipe. Log entries keep their snapshot."""
    recipe = _get_recipe(db, user, recipe_id, for_update=True)
    recipe.food.archived_at = utcnow()
    db.commit()


# --- Saved meals ---


@dataclass(frozen=True)
class MealItem:
    """A saved-meal item worked out from its food as it is now."""

    item: SavedMealItem
    portion: Portion | None  # None when the item cannot be logged right now
    unavailable: str | None  # why not, in words for the user


@dataclass(frozen=True)
class SavedMealView:
    meal: SavedMeal
    items: list[MealItem]
    totals: Totals  # of the available items


@dataclass(frozen=True)
class Skipped:
    food_name: str
    reason: str


@dataclass(frozen=True)
class LoggedMeal:
    entries: list[FoodLogEntry]
    skipped: list[Skipped]


def _meal_item(item: SavedMealItem) -> MealItem:
    try:
        return MealItem(item, nutrition_service.loggable_portion(item.food, item.quantity, item.quantity_unit), None)
    except (NotFoundError, UnprocessableError) as exc:
        return MealItem(item, None, exc.detail)


def _meal_view(meal: SavedMeal) -> SavedMealView:
    items = [_meal_item(i) for i in meal.items]
    return SavedMealView(meal=meal, items=items, totals=add_up(i.portion.totals for i in items if i.portion))


def _get_saved_meal(db: Session, user: User, saved_meal_id: int, *, for_update: bool = False) -> SavedMeal:
    meal = repo.get_saved_meal(db, user.id, saved_meal_id, for_update=for_update)
    if meal is None:
        raise NotFoundError("Saved meal not found")
    return meal


def list_saved_meals(db: Session, user: User) -> list[SavedMealView]:
    return [_meal_view(m) for m in repo.list_saved_meals(db, user.id)]


def get_saved_meal(db: Session, user: User, saved_meal_id: int) -> SavedMealView:
    return _meal_view(_get_saved_meal(db, user, saved_meal_id))


def _items(db: Session, user: User, portions: list[PortionIn], already_in: set[int]) -> list[SavedMealItem]:
    """New items, each checked like a log entry."""
    foods = food_repo.visible_foods(db, user.id, {p.food_id for p in portions})
    items = []
    for position, portion in enumerate(portions):
        food = foods.get(portion.food_id)
        # A food archived since the meal was saved may stay in it, as an item that cannot be logged.
        if food is None or food.archived_at is None or food.id not in already_in:
            nutrition_service.loggable_portion(food, portion.quantity, portion.unit)
        items.append(SavedMealItem(food=food, position=position, quantity=portion.quantity, quantity_unit=portion.unit))
    return items


def create_saved_meal(db: Session, user: User, data: SavedMealWrite) -> SavedMealView:
    nutrition_service.check_text(data.name)
    meal = SavedMeal(user_id=user.id, name=data.name, items=_items(db, user, data.items, set()))
    db.add(meal)
    _commit(db)
    return get_saved_meal(db, user, meal.id)


def saved_meal_from_log(db: Session, user: User, data: SavedMealFromLog) -> SavedMealView:
    """Save one meal slot of a day as a saved meal, leaving out what could not be logged again as entered."""
    nutrition_service.check_text(data.name)
    entries = [e for e in food_repo.entries_on(db, user.id, data.eaten_on) if e.meal == data.meal]
    if not entries:
        raise UnprocessableError("Nothing is logged for this meal on that day")
    foods = food_repo.visible_foods(db, user.id, {e.food_id for e in entries if e.food_id is not None})
    items: list[SavedMealItem] = []
    for entry in entries:
        food = foods.get(entry.food_id)
        try:
            nutrition_service.loggable_portion(food, entry.quantity, entry.quantity_unit)
        except (NotFoundError, UnprocessableError):
            continue
        items.append(
            SavedMealItem(food=food, position=len(items), quantity=entry.quantity, quantity_unit=entry.quantity_unit)
        )
    if not items:
        raise UnprocessableError("None of the foods logged for this meal can be logged again, so nothing was saved")
    if len(items) > MAX_ITEMS:
        raise UnprocessableError(f"A saved meal holds up to {MAX_ITEMS} foods and this meal has {len(items)}")
    meal = SavedMeal(user_id=user.id, name=data.name, items=items)
    db.add(meal)
    _commit(db)
    return get_saved_meal(db, user, meal.id)


def update_saved_meal(db: Session, user: User, saved_meal_id: int, data: SavedMealWrite) -> SavedMealView:
    nutrition_service.check_text(data.name)
    meal = _get_saved_meal(db, user, saved_meal_id, for_update=True)
    items = _items(db, user, data.items, {i.food_id for i in meal.items})
    meal.name = data.name
    meal.items = items
    meal.updated_at = utcnow()  # also when only the items changed
    _commit(db)
    return get_saved_meal(db, user, meal.id)


def delete_saved_meal(db: Session, user: User, saved_meal_id: int) -> None:
    db.delete(_get_saved_meal(db, user, saved_meal_id, for_update=True))
    db.commit()


def log_saved_meal(db: Session, user: User, saved_meal_id: int, data: LogSavedMeal) -> LoggedMeal:
    """Log every item that can be logged, as one transaction: all of the entries or none."""
    items = get_saved_meal(db, user, saved_meal_id).items
    entries = [
        nutrition_service.new_entry(user, i.portion, data.eaten_on, data.meal) for i in items if i.portion is not None
    ]
    if not entries:
        raise UnprocessableError("None of the foods in this meal can be logged right now")
    skipped = [Skipped(food_name=i.item.food.name, reason=i.unavailable) for i in items if i.portion is None]
    db.add_all(entries)
    _commit(db)
    return LoggedMeal(entries=entries, skipped=skipped)
