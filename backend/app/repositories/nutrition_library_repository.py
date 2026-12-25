"""Queries for recipes and saved meals. Every one is limited to its owner.

Stars and the food lists of the library are in nutrition_repository, next to the other
food queries.
"""

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, contains_eager, selectinload

from app.models import Food, Recipe, RecipeIngredient, SavedMeal, SavedMealItem
from app.repositories.nutrition_repository import is_id


def _recipes(user_id: int) -> Select[tuple[Recipe]]:
    """The user's recipes that are not archived, with their food, ingredients and ingredient foods."""
    return (
        select(Recipe)
        .join(Recipe.food)
        .where(Recipe.user_id == user_id, Food.archived_at.is_(None))
        .options(contains_eager(Recipe.food), selectinload(Recipe.ingredients).selectinload(RecipeIngredient.food))
    )


def list_recipes(db: Session, user_id: int) -> list[Recipe]:
    return list(db.scalars(_recipes(user_id).order_by(func.lower(Food.name), Recipe.id)))


def get_recipe(db: Session, user_id: int, recipe_id: int, *, for_update: bool = False) -> Recipe | None:
    """One recipe. `for_update` holds its row until the transaction ends, so two saves of the
    same recipe run one after the other and the second starts from what the first left."""
    if not is_id(recipe_id):
        return None
    stmt = _recipes(user_id).where(Recipe.id == recipe_id)
    if for_update:
        # Its own statement: the read below has to start after the row is ours.
        db.execute(select(Recipe.id).where(Recipe.id == recipe_id, Recipe.user_id == user_id).with_for_update())
        stmt = stmt.execution_options(populate_existing=True)
    return db.scalar(stmt)


def _saved_meals(user_id: int) -> Select[tuple[SavedMeal]]:
    return (
        select(SavedMeal)
        .where(SavedMeal.user_id == user_id)
        .options(selectinload(SavedMeal.items).selectinload(SavedMealItem.food))
    )


def list_saved_meals(db: Session, user_id: int) -> list[SavedMeal]:
    return list(db.scalars(_saved_meals(user_id).order_by(func.lower(SavedMeal.name), SavedMeal.id)))


def get_saved_meal(db: Session, user_id: int, saved_meal_id: int, *, for_update: bool = False) -> SavedMeal | None:
    """One saved meal. `for_update` as for `get_recipe`."""
    if not is_id(saved_meal_id):
        return None
    stmt = _saved_meals(user_id).where(SavedMeal.id == saved_meal_id)
    if for_update:
        db.execute(
            select(SavedMeal.id).where(SavedMeal.id == saved_meal_id, SavedMeal.user_id == user_id).with_for_update()
        )
        stmt = stmt.execution_options(populate_existing=True)
    return db.scalar(stmt)
