"""The food library: recipes and saved meals. See docs/nutrition-api.md for the contract.

Starring a food and the library's food lists are in the nutrition router, with the other
`/foods` paths.
"""

from collections.abc import Iterable

from fastapi import APIRouter, Response, status
from sqlalchemy.orm import Session

from app.auth.dependencies import CurrentUser, DbSession
from app.models import RecipeIngredient, User
from app.routers.nutrition import entry_read, food_read, nutrients, to_float
from app.schemas.nutrition import Nutrients
from app.schemas.nutrition_library import (
    LogSavedMeal,
    LogSavedMealResult,
    PortionRead,
    RecipeRead,
    RecipeWrite,
    SavedMealFromLog,
    SavedMealRead,
    SavedMealWrite,
    SkippedItem,
)
from app.services import nutrition_library_service as library_service
from app.services import nutrition_service
from app.services.nutrition_library_service import MealItem, RecipeView, SavedMealView
from app.services.nutrition_service import FoodMarks

router = APIRouter(prefix="/nutrition", tags=["nutrition"])

NOT_FOUND = {404: {"description": "Not found, archived or another user's"}}


def _ingredient_read(ingredient: RecipeIngredient, marks: FoodMarks) -> PortionRead:
    """A recipe ingredient: the snapshot it was saved with, next to its food as it is now."""
    food = ingredient.food
    return PortionRead(
        id=ingredient.id,
        food_id=ingredient.food_id,
        food=None if food is None else food_read(food, marks),
        food_name=ingredient.food_name,
        brand=ingredient.brand,
        basis=ingredient.basis,
        serving_size=to_float(ingredient.serving_size),
        quantity=float(ingredient.quantity),
        unit=ingredient.quantity_unit,
        amount=float(ingredient.amount),
        nutrients=nutrients(ingredient),
        available=food is not None and food.archived_at is None,
    )


def _recipe_read(view: RecipeView, marks: FoodMarks) -> RecipeRead:
    recipe = view.recipe
    return RecipeRead(
        id=recipe.id,
        name=recipe.food.name,
        servings=float(recipe.servings),
        cooked_weight=to_float(recipe.cooked_weight),
        total_weight=float(view.total_weight),
        notes=recipe.notes,
        ingredients=[_ingredient_read(i, marks) for i in recipe.ingredients],
        totals=nutrients(view.totals),
        per_serving=nutrients(view.per_serving),
        food=food_read(recipe.food, marks),
        updated_at=recipe.updated_at,
    )


def _recipe_reads(db: Session, user: User, views: Iterable[RecipeView]) -> list[RecipeRead]:
    """Recipes with stars and recipe ids on every food in them, loaded once for all of them."""
    views = list(views)
    foods = [v.recipe.food for v in views]
    foods += [i.food for v in views for i in v.recipe.ingredients if i.food is not None]
    marks = nutrition_service.food_marks(db, user, foods)
    return [_recipe_read(v, marks) for v in views]


def _item_read(state: MealItem, marks: FoodMarks) -> PortionRead:
    """A saved-meal item: everything is the food as it is now."""
    item, portion, food = state.item, state.portion, state.item.food
    return PortionRead(
        id=item.id,
        food_id=item.food_id,
        food=food_read(food, marks),
        food_name=food.name,
        brand=food.brand,
        basis=food.basis,
        serving_size=to_float(food.serving_size),
        quantity=float(item.quantity),
        unit=item.quantity_unit,
        amount=None if portion is None else float(portion.amount),
        nutrients=Nutrients() if portion is None else nutrients(portion.totals),
        available=portion is not None,
    )


def _meal_read(view: SavedMealView, marks: FoodMarks) -> SavedMealRead:
    return SavedMealRead(
        id=view.meal.id,
        name=view.meal.name,
        items=[_item_read(i, marks) for i in view.items],
        totals=nutrients(view.totals),
        updated_at=view.meal.updated_at,
    )


def _meal_reads(db: Session, user: User, views: Iterable[SavedMealView]) -> list[SavedMealRead]:
    views = list(views)
    marks = nutrition_service.food_marks(db, user, (i.item.food for v in views for i in v.items))
    return [_meal_read(v, marks) for v in views]


# --- Recipes ---


@router.get("/recipes")
def list_recipes(user: CurrentUser, db: DbSession) -> list[RecipeRead]:
    """The user's recipes by name. Archived recipes are left out."""
    return _recipe_reads(db, user, library_service.list_recipes(db, user))


@router.post("/recipes", status_code=status.HTTP_201_CREATED)
def create_recipe(data: RecipeWrite, user: CurrentUser, db: DbSession) -> RecipeRead:
    """Make a recipe from foods the user can log. It becomes a food of its own, logged by serving or grams."""
    return _recipe_reads(db, user, [library_service.create_recipe(db, user, data)])[0]


@router.get("/recipes/{recipe_id}", responses=NOT_FOUND)
def read_recipe(recipe_id: int, user: CurrentUser, db: DbSession) -> RecipeRead:
    return _recipe_reads(db, user, [library_service.get_recipe(db, user, recipe_id)])[0]


@router.put("/recipes/{recipe_id}", responses=NOT_FOUND)
def replace_recipe(recipe_id: int, data: RecipeWrite, user: CurrentUser, db: DbSession) -> RecipeRead:
    """Replace the recipe, ingredient list included. Every ingredient is worked out again from its food."""
    return _recipe_reads(db, user, [library_service.update_recipe(db, user, recipe_id, data)])[0]


@router.delete("/recipes/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def archive_recipe(recipe_id: int, user: CurrentUser, db: DbSession) -> Response:
    """Archive the recipe: it leaves the lists and search. Past log entries keep their snapshot."""
    library_service.archive_recipe(db, user, recipe_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Saved meals ---


@router.get("/saved-meals")
def list_saved_meals(user: CurrentUser, db: DbSession) -> list[SavedMealRead]:
    """The user's saved meals by name, each worked out from its foods as they are now."""
    return _meal_reads(db, user, library_service.list_saved_meals(db, user))


@router.post("/saved-meals", status_code=status.HTTP_201_CREATED)
def create_saved_meal(data: SavedMealWrite, user: CurrentUser, db: DbSession) -> SavedMealRead:
    return _meal_reads(db, user, [library_service.create_saved_meal(db, user, data)])[0]


@router.post("/saved-meals/from-log", status_code=status.HTTP_201_CREATED)
def save_meal_from_log(data: SavedMealFromLog, user: CurrentUser, db: DbSession) -> SavedMealRead:
    """Save what is logged in one meal slot of a day as a saved meal.

    Entries that could not be logged again as entered are left out; 422 when nothing is left.
    """
    return _meal_reads(db, user, [library_service.saved_meal_from_log(db, user, data)])[0]


@router.get("/saved-meals/{saved_meal_id}", responses=NOT_FOUND)
def read_saved_meal(saved_meal_id: int, user: CurrentUser, db: DbSession) -> SavedMealRead:
    return _meal_reads(db, user, [library_service.get_saved_meal(db, user, saved_meal_id)])[0]


@router.put("/saved-meals/{saved_meal_id}", responses=NOT_FOUND)
def replace_saved_meal(saved_meal_id: int, data: SavedMealWrite, user: CurrentUser, db: DbSession) -> SavedMealRead:
    """Replace the name and the item list."""
    return _meal_reads(db, user, [library_service.update_saved_meal(db, user, saved_meal_id, data)])[0]


@router.delete("/saved-meals/{saved_meal_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_saved_meal(saved_meal_id: int, user: CurrentUser, db: DbSession) -> Response:
    """Delete the saved meal. Log entries made from it are kept."""
    library_service.delete_saved_meal(db, user, saved_meal_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/saved-meals/{saved_meal_id}/log", status_code=status.HTTP_201_CREATED, responses=NOT_FOUND)
def log_saved_meal(saved_meal_id: int, data: LogSavedMeal, user: CurrentUser, db: DbSession) -> LogSavedMealResult:
    """Log every item that can be logged right now to a day and meal slot, all in one go.

    Items that cannot be logged are listed in `skipped`; 422 when none can.
    """
    logged = library_service.log_saved_meal(db, user, saved_meal_id, data)
    return LogSavedMealResult(
        entries=[entry_read(e) for e in logged.entries],
        skipped=[SkippedItem(food_name=s.food_name, reason=s.reason) for s in logged.skipped],
    )
