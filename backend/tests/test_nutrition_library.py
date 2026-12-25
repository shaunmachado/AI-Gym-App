"""Food library API: starred foods, recipes and saved meals.

The numbers are worked out by hand from three foods:
- Oats (hand-entered): per 100 g 380 kcal, 13 g protein, 60 g carbs, 7 g fat; a serving is 40 g.
- Milk (hand-entered, a drink): per 100 ml 64 kcal, 3.4 g protein, 4.8 g carbs, 3.6 g fat,
  4.8 g sugar; a serving is 250 ml.
- Nutella (Open Food Facts fixture): per 100 g 539 kcal, 6.3 g protein, 57.5 g carbs, 30.9 g fat,
  56.3 g sugar, 10.6 g saturated fat, 43 mg sodium; no fibre value and no serving size.
"""

import copy
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import delete, event, func, select, text
from sqlalchemy.orm import Session

from app.ai.user_context import build_nutrition_context
from app.analytics.ranges import utcnow
from app.models import Food, FoodLogEntry, Recipe, RecipeIngredient, SavedFood, SavedMeal, SavedMealItem, User
from app.models.nutrition import NUTRIENTS
from app.schemas.nutrition import FoodCreate
from app.schemas.nutrition_library import RecipeWrite, SavedMealWrite
from app.services import nutrition_library_service as library_service
from app.services import nutrition_service
from app.utils.errors import UnprocessableError
from tests.conftest import headers_for
from tests.test_nutrition import (  # noqa: F401
    API,
    DAY,
    WAITING_ON_THIS_SESSION,
    committed_user_id,
    log,
    logged,
    make_food,
    off,
    scan,
    user_named,
)
from tests.test_open_food_facts import NUTELLA

NUTELLA_CODE = "3017624010701"
# 15 g of Nutella, as in test_nutrition.test_log_grams.
NUTELLA_15G = {
    "energy_kcal": 80.85,
    "protein_g": 0.95,
    "carbs_g": 8.63,
    "fat_g": 4.64,
    "fiber_g": None,
    "sugar_g": 8.45,
    "saturated_fat_g": 1.59,
    "sodium_mg": 6.45,
}


def nutrients(**known) -> dict:
    """All eight nutrients, null unless given."""
    return {n: None for n in NUTRIENTS} | known


def portion(food: dict, quantity, unit: str = "g") -> dict:
    return {"food_id": food["id"], "quantity": str(quantity), "unit": unit}


def recipe_body(*ingredients: dict, **changes) -> dict:
    return {"name": "Porridge", "servings": "2", "ingredients": list(ingredients)} | changes


def make_recipe(client, headers, *ingredients: dict, **changes) -> dict:
    response = client.post(f"{API}/recipes", json=recipe_body(*ingredients, **changes), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def meal_body(*items: dict, **changes) -> dict:
    return {"name": "Usual breakfast", "items": list(items)} | changes


def make_meal(client, headers, *items: dict, **changes) -> dict:
    response = client.post(f"{API}/saved-meals", json=meal_body(*items, **changes), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def fetch(client, headers, path: str, **params):
    response = client.get(f"{API}{path}", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def put(client, headers, path: str, body: dict | None = None) -> dict:
    response = client.put(f"{API}{path}", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def star(client, headers, food: dict) -> dict:
    return put(client, headers, f"/foods/{food['id']}/saved")


def patch_food(client, headers, food: dict, changes: dict) -> dict:
    response = client.patch(f"{API}/foods/{food['id']}", json=changes, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def archive_food(client, headers, food: dict) -> None:
    assert client.delete(f"{API}/foods/{food['id']}", headers=headers).status_code == 204


def log_meal(client, headers, meal: dict, eaten_on: str = DAY, slot: str = "lunch"):
    return client.post(
        f"{API}/saved-meals/{meal['id']}/log", json={"eaten_on": eaten_on, "meal": slot}, headers=headers
    )


def names(foods: list[dict]) -> list[str]:
    return [f["name"] for f in foods]


def remove_calories(client, headers, off, db, food: dict) -> None:  # noqa: F811
    """Open Food Facts drops the product's nutrition values and the cached food is refreshed."""
    off.products[food["barcode"]]["product"]["nutriments"] = {}
    db.get(Food, food["id"]).fetched_at = utcnow() - timedelta(days=31)
    db.commit()
    assert scan(client, headers, food["barcode"])["per_100"]["energy_kcal"] is None


@pytest.fixture
def oats(client, auth_headers) -> dict:
    return make_food(client, auth_headers)


@pytest.fixture
def milk(client, auth_headers) -> dict:
    per_100 = {"energy_kcal": "64", "protein_g": "3.4", "carbs_g": "4.8", "fat_g": "3.6", "sugar_g": "4.8"}
    return make_food(
        client, auth_headers, name="Milk", basis="ml", serving_size="250", serving_label="1 glass", per_100=per_100
    )


@pytest.fixture
def nutella(client, auth_headers, off) -> dict:  # noqa: F811
    return scan(client, auth_headers, NUTELLA_CODE)


# --- Stars ---


def test_starring_a_food_is_idempotent(client, auth_headers, oats, db):
    assert oats["is_saved"] is False
    url = f"{API}/foods/{oats['id']}/saved"
    for _ in range(2):
        response = client.put(url, headers=auth_headers)
        assert response.status_code == 200, response.text
        assert response.json() == {**oats, "is_saved": True}
    assert db.scalar(select(func.count()).select_from(SavedFood)) == 1
    assert fetch(client, auth_headers, f"/foods/{oats['id']}")["is_saved"] is True

    for _ in range(2):
        assert client.delete(url, headers=auth_headers).status_code == 204
    assert fetch(client, auth_headers, f"/foods/{oats['id']}")["is_saved"] is False
    assert db.scalar(select(func.count()).select_from(SavedFood)) == 0


def test_only_foods_the_user_can_log_can_be_starred(client, auth_headers, oats, nutella):
    other = headers_for(client, "other@example.com")
    theirs = make_food(client, other, name="Their food")
    gone = make_food(client, auth_headers, name="Gone")
    star(client, auth_headers, gone)
    archive_food(client, auth_headers, gone)

    for food_id in (theirs["id"], gone["id"], 999999):
        assert client.put(f"{API}/foods/{food_id}/saved", headers=auth_headers).status_code == 404
    assert star(client, auth_headers, nutella)["is_saved"] is True  # a shared food
    # Removing a star never fails: not for an archived, an unknown or somebody else's food.
    for food_id in (gone["id"], 999999, theirs["id"], oats["id"]):
        assert client.delete(f"{API}/foods/{food_id}/saved", headers=auth_headers).status_code == 204
    assert names(fetch(client, auth_headers, "/foods", scope="saved")) == ["Nutella"]


def test_stars_belong_to_one_user(client, auth_headers, nutella):
    other = headers_for(client, "other@example.com")
    star(client, auth_headers, nutella)
    assert fetch(client, other, f"/foods/{nutella['id']}")["is_saved"] is False
    assert fetch(client, other, "/foods", scope="saved") == []

    star(client, other, nutella)
    assert client.delete(f"{API}/foods/{nutella['id']}/saved", headers=auth_headers).status_code == 204
    assert fetch(client, auth_headers, f"/foods/{nutella['id']}")["is_saved"] is False
    assert fetch(client, other, f"/foods/{nutella['id']}")["is_saved"] is True


def test_every_food_response_has_the_star_and_the_recipe_id(client, auth_headers, oats, milk, nutella):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(nutella, 15), portion(milk, 100, "ml"))
    dish = recipe["food"]
    for food in (oats, nutella, dish):
        assert star(client, auth_headers, food)["is_saved"] is True
    # Milk is the one food without a star; the dish is the one with a recipe id.
    expected = {
        oats["id"]: (True, None),
        nutella["id"]: (True, None),
        milk["id"]: (False, None),
        dish["id"]: (True, recipe["id"]),
    }

    def check(foods: list[dict], ids: list[int]) -> None:
        assert [f["id"] for f in foods] == ids
        assert [(f["is_saved"], f["recipe_id"]) for f in foods] == [expected[i] for i in ids]

    check([scan(client, auth_headers, NUTELLA_CODE)], [nutella["id"]])
    check([fetch(client, auth_headers, f"/foods/{i}") for i in expected], list(expected))
    check([patch_food(client, auth_headers, oats, {"brand": "Acme"})], [oats["id"]])
    check([patch_food(client, auth_headers, milk, {"brand": "Dairy"})], [milk["id"]])
    fresh = make_food(client, auth_headers, name="Fresh")
    assert (fresh["is_saved"], fresh["recipe_id"]) == (False, None)

    # Search: the user's own foods first, then shared ones, each by name.
    check(fetch(client, auth_headers, "/foods", q="o"), [oats["id"], dish["id"], nutella["id"]])
    check(fetch(client, auth_headers, "/foods", scope="saved"), [nutella["id"], oats["id"], dish["id"]])
    check(fetch(client, auth_headers, "/foods", scope="custom", q="i"), [milk["id"]])
    check(fetch(client, auth_headers, "/foods", scope="recipes"), [dish["id"]])
    for food in (milk, dish):
        logged(client, auth_headers, food["id"], 100, unit=food["basis"])
    check(fetch(client, auth_headers, "/foods"), [dish["id"], milk["id"]])  # recently logged

    # Nested in a recipe: its own food and each ingredient's food.
    meal = make_meal(client, auth_headers, portion(dish, 1, "serving"), portion(milk, 100, "ml"))
    recipe = fetch(client, auth_headers, f"/recipes/{recipe['id']}")
    for read in (recipe, fetch(client, auth_headers, "/recipes")[0]):
        check([read["food"]], [dish["id"]])
        check([i["food"] for i in read["ingredients"]], [oats["id"], nutella["id"], milk["id"]])
    assert dish | {"is_saved": True} == recipe["food"]
    # Nested in a saved meal.
    for read in (
        fetch(client, auth_headers, f"/saved-meals/{meal['id']}"),
        fetch(client, auth_headers, "/saved-meals")[0],
    ):
        check([i["food"] for i in read["items"]], [dish["id"], milk["id"]])
    assert recipe["food"]["source"] == "recipe" and recipe["food"]["is_custom"] is False


# --- Food scopes ---


def test_scopes_list_by_name_and_filter(client, auth_headers, nutella, off):  # noqa: F811
    cola = scan(client, auth_headers, "5449000000996")
    apple_1 = make_food(client, auth_headers, name="apple")
    apple_2 = make_food(client, auth_headers, name="Apple", brand="Orchard")
    banana = make_food(client, auth_headers, name="banana")
    zucchini = make_food(client, auth_headers, name="Zucchini")
    cherry = make_food(client, auth_headers, name="Cherry")
    bread = make_recipe(client, auth_headers, portion(banana, 100), name="Banana bread")["food"]
    toast = make_recipe(client, auth_headers, portion(apple_1, 100), name="avocado toast")["food"]
    old_recipe = make_recipe(client, auth_headers, portion(apple_1, 100), name="Aged stew")
    for food in (zucchini, nutella, bread, banana, cherry, old_recipe["food"]):
        star(client, auth_headers, food)
    archive_food(client, auth_headers, cherry)
    assert client.delete(f"{API}/recipes/{old_recipe['id']}", headers=auth_headers).status_code == 204
    other = headers_for(client, "other@example.com")
    star(client, other, cola)
    make_recipe(client, other, portion(make_food(client, other, name="Their apple"), 100), name="Their pie")

    def listed(scope: str, **params) -> list[dict]:
        return fetch(client, auth_headers, "/foods", scope=scope, **params)

    # By name without regard to case, then by id; never an archived food or another user's.
    custom = listed("custom")
    assert names(custom) == ["apple", "Apple", "banana", "Zucchini"]
    assert [f["id"] for f in custom[:2]] == [apple_1["id"], apple_2["id"]]
    assert all(f["source"] == "custom" for f in custom)
    assert names(listed("recipes")) == ["avocado toast", "Banana bread"]
    assert names(listed("saved")) == ["banana", "Banana bread", "Nutella", "Zucchini"]

    # `q` filters inside the scope, on name or brand.
    assert names(listed("saved", q="BAN")) == ["banana", "Banana bread"]
    assert names(listed("custom", q="ban")) == ["banana"]
    assert names(listed("custom", q="orchard")) == ["Apple"]
    assert names(listed("recipes", q="Toast")) == ["avocado toast"]
    assert names(listed("saved", q="ferrero")) == ["Nutella"]
    assert listed("recipes", q="apple") == [] and listed("saved", q="cola") == []
    assert listed("custom", q="%") == []
    assert names(listed("custom", q="  ")) == names(custom)

    assert names(listed("custom", limit=2)) == ["apple", "Apple"]
    assert len(listed("custom", limit=100)) == 4
    assert client.get(f"{API}/foods", params={"scope": "custom", "limit": 101}, headers=auth_headers).status_code == 422
    assert client.get(f"{API}/foods", params={"scope": "mine"}, headers=auth_headers).status_code == 422

    # `all` is the default and still searches everything the user can log, recipes included.
    assert names(listed("all", q="ban")) == ["banana", "Banana bread"]
    assert names(fetch(client, auth_headers, "/foods", q="a", limit=100)) == [
        "apple",
        "Apple",
        "avocado toast",
        "banana",
        "Banana bread",
        "Coca-Cola Original",
        "Nutella",
    ]
    logged(client, auth_headers, toast["id"], 1, unit="serving")
    assert names(listed("all")) == ["avocado toast"] == names(fetch(client, auth_headers, "/foods"))

    # The other user has a library of their own.
    assert names(fetch(client, other, "/foods", scope="saved")) == ["Coca-Cola Original"]
    assert names(fetch(client, other, "/foods", scope="custom")) == ["Their apple"]
    assert names(fetch(client, other, "/foods", scope="recipes")) == ["Their pie"]


def test_get_food(client, auth_headers, oats, nutella):
    recipe = make_recipe(client, auth_headers, portion(oats, 100))
    assert fetch(client, auth_headers, f"/foods/{oats['id']}") == oats
    assert fetch(client, auth_headers, f"/foods/{nutella['id']}") == nutella
    assert fetch(client, auth_headers, f"/foods/{recipe['food']['id']}") == recipe["food"]

    other = headers_for(client, "other@example.com")
    assert fetch(client, other, f"/foods/{nutella['id']}")["id"] == nutella["id"]
    for food_id in (oats["id"], recipe["food"]["id"], 999999):
        assert client.get(f"{API}/foods/{food_id}", headers=other).status_code == 404
    archive_food(client, auth_headers, oats)
    assert client.get(f"{API}/foods/{oats['id']}", headers=auth_headers).status_code == 404
    assert client.get(f"{API}/foods/abc", headers=auth_headers).status_code == 422


def selects(connection, db, call: Callable) -> int:
    """How many SELECTs a request runs. The session is emptied first, so nothing is already loaded."""
    db.expunge_all()
    statements: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany) -> None:
        statements.append(statement)

    event.listen(connection, "before_cursor_execute", record)
    try:
        response = call()
    finally:
        event.remove(connection, "before_cursor_execute", record)
    assert response.status_code == 200, response.text
    return sum(s.lstrip().upper().startswith("SELECT") for s in statements)


def test_lists_do_not_run_a_query_per_food(client, auth_headers, connection, db):
    paths = ["/foods?scope=custom", "/foods?scope=saved", "/foods?scope=recipes", "/foods?q=food", "/foods"]
    paths += ["/recipes", "/saved-meals"]

    def add_foods(start: int, stop: int) -> None:
        for n in range(start, stop):
            food = make_food(client, auth_headers, name=f"Food {n}")
            dish = make_recipe(client, auth_headers, portion(food, 100), portion(food, 1, "serving"), name=f"Dish {n}")
            make_meal(client, auth_headers, portion(food, 10), portion(dish["food"], 1, "serving"), name=f"Meal {n}")
            for starred in (food, dish["food"]):
                star(client, auth_headers, starred)
                logged(client, auth_headers, starred["id"], 10)

    def counts() -> dict[str, int]:
        return {p: selects(connection, db, lambda p=p: client.get(f"{API}{p}", headers=auth_headers)) for p in paths}

    add_foods(0, 2)
    with_two = counts()
    add_foods(2, 9)
    assert counts() == with_two
    assert len(fetch(client, auth_headers, "/foods", scope="saved")) == 18
    assert len(fetch(client, auth_headers, "/recipes")) == len(fetch(client, auth_headers, "/saved-meals")) == 9


# --- Recipes ---


def test_recipe_totals_weight_serving_and_food(client, auth_headers, oats, milk, nutella):
    recipe = make_recipe(
        client,
        auth_headers,
        portion(oats, 2, "serving"),
        portion(milk, 300, "ml"),
        portion(nutella, 15),
        notes="  Stir well.\nServe warm.  ",
    )
    assert recipe["name"] == "Porridge" and recipe["servings"] == 2.0
    assert recipe["cooked_weight"] is None and recipe["notes"] == "Stir well.\nServe warm."
    assert datetime.fromisoformat(recipe["updated_at"]).tzinfo is not None

    first, second, third = recipe["ingredients"]
    assert first == {
        "id": first["id"],
        "food_id": oats["id"],
        "food": oats,
        "food_name": "Oats",
        "brand": None,
        "basis": "g",
        "serving_size": 40.0,
        "quantity": 2.0,
        "unit": "serving",
        "amount": 80.0,
        "nutrients": nutrients(energy_kcal=304.0, protein_g=10.4, carbs_g=48.0, fat_g=5.6),
        "available": True,
    }
    assert (second["food_name"], second["basis"], second["quantity"], second["unit"]) == ("Milk", "ml", 300.0, "ml")
    assert second["amount"] == 300.0 and second["serving_size"] == 250.0
    assert second["nutrients"] == nutrients(energy_kcal=192.0, protein_g=10.2, carbs_g=14.4, fat_g=10.8, sugar_g=14.4)
    assert (third["food_name"], third["brand"], third["amount"]) == ("Nutella", "Ferrero", 15.0)
    assert third["nutrients"] == NUTELLA_15G and third["serving_size"] is None

    # Sum of the ingredients. No ingredient has fibre, so it is null; oats count as 0 g sugar.
    assert recipe["totals"] == nutrients(
        energy_kcal=576.85,  # 304 + 192 + 80.85
        protein_g=21.55,  # 10.4 + 10.2 + 0.95
        carbs_g=71.03,  # 48 + 14.4 + 8.63
        fat_g=21.04,  # 5.6 + 10.8 + 4.64
        sugar_g=22.85,  # 14.4 + 8.45
        saturated_fat_g=1.59,
        sodium_mg=6.45,
    )
    assert recipe["total_weight"] == 395.0  # 80 g + 300 ml + 15 g
    # Totals / 2, rounded half up.
    assert recipe["per_serving"] == nutrients(
        energy_kcal=288.43,  # 288.425
        protein_g=10.78,  # 10.775
        carbs_g=35.52,  # 35.515
        fat_g=10.52,
        sugar_g=11.43,  # 11.425
        saturated_fat_g=0.8,  # 0.795
        sodium_mg=3.23,  # 3.225
    )
    assert recipe["food"] == {
        "id": recipe["food"]["id"],
        "source": "recipe",
        "barcode": None,
        "name": "Porridge",
        "brand": None,
        "basis": "g",
        "serving_size": 197.5,  # 395 / 2
        "serving_label": "1 serving",
        "image_url": None,
        # Totals * 100 / 395.
        "per_100": nutrients(
            energy_kcal=146.04,  # 146.038
            protein_g=5.46,  # 5.4557
            carbs_g=17.98,  # 17.9823
            fat_g=5.33,  # 5.3266
            sugar_g=5.78,  # 5.7848
            saturated_fat_g=0.4,  # 0.4025
            sodium_mg=1.63,  # 1.6329
        ),
        "is_custom": False,
        "complete": True,
        "is_saved": False,
        "recipe_id": recipe["id"],
        "archived": False,
    }
    assert fetch(client, auth_headers, f"/recipes/{recipe['id']}") == recipe
    assert fetch(client, auth_headers, "/recipes") == [recipe]


def test_recipe_with_a_cooked_weight(client, auth_headers, oats, milk, nutella):
    recipe = make_recipe(
        client,
        auth_headers,
        portion(oats, 2, "serving"),
        portion(milk, 300, "ml"),
        portion(nutella, 15),
        servings="4",
        cooked_weight="350",
    )
    assert recipe["cooked_weight"] == 350.0 and recipe["total_weight"] == 350.0
    assert recipe["totals"]["energy_kcal"] == 576.85  # the ingredients are the same
    assert recipe["food"]["serving_size"] == 87.5  # 350 / 4
    # Totals * 100 / 350: the dish lost water, so 100 g of it holds more.
    assert recipe["food"]["per_100"] == nutrients(
        energy_kcal=164.81,  # 164.814
        protein_g=6.16,  # 6.157
        carbs_g=20.29,  # 20.294
        fat_g=6.01,  # 6.011
        sugar_g=6.53,  # 6.529
        saturated_fat_g=0.45,  # 0.454
        sodium_mg=1.84,  # 1.843
    )
    assert recipe["per_serving"] == nutrients(
        energy_kcal=144.21,  # 144.2125
        protein_g=5.39,  # 5.3875
        carbs_g=17.76,  # 17.7575
        fat_g=5.26,
        sugar_g=5.71,  # 5.7125
        saturated_fat_g=0.4,  # 0.3975
        sodium_mg=1.61,  # 1.6125
    )


def test_recipe_serving_size_is_rounded_to_two_decimals(client, auth_headers, oats):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), servings="3")
    assert recipe["food"]["serving_size"] == 33.33
    assert recipe["per_serving"]["energy_kcal"] == 126.67  # 380 / 3
    half = make_recipe(client, auth_headers, portion(oats, 100), servings="0.5")
    assert half["servings"] == 0.5 and half["food"]["serving_size"] == 200.0
    assert half["per_serving"]["energy_kcal"] == 760.0


def test_recipe_validation(client, auth_headers, oats, nutella, off):  # noqa: F811
    off.products["12345670"] = {"status": "success", "product": copy.deepcopy(NUTELLA["product"]) | {"nutriments": {}}}
    no_calories = scan(client, auth_headers, "12345670")
    theirs = make_food(client, headers_for(client, "other@example.com"), name="Their food")
    archived = make_food(client, auth_headers, name="Archived")
    archive_food(client, auth_headers, archived)
    recipe = make_recipe(client, auth_headers, portion(oats, 100))
    base = recipe_body(portion(oats, 100))

    def both(body: dict) -> list[int]:
        """The status of creating a recipe from the body and of replacing the existing one with it."""
        created = client.post(f"{API}/recipes", json=body, headers=auth_headers)
        replaced = client.put(f"{API}/recipes/{recipe['id']}", json=body, headers=auth_headers)
        return [created.status_code, replaced.status_code]

    unprocessable = [
        {"name": "No ingredients", "servings": "1"},
        base | {"name": ""},
        base | {"name": " \n "},
        base | {"name": "x" * 301},
        base | {"servings": "0"},
        base | {"servings": "1000.01"},
        base | {"servings": "1.234"},
        base | {"cooked_weight": "0"},
        base | {"cooked_weight": "100000.01"},
        base | {"notes": "x" * 5001},
        base | {"ingredients": []},
        base | {"ingredients": [portion(oats, 1)] * 51},
        recipe_body(portion(oats, 0)),
        recipe_body(portion(oats, 10001)),
        recipe_body(portion(oats, "1.234")),
        recipe_body(portion(oats, 1, "cup")),
        recipe_body(portion(oats, 100, "ml")),  # oats are measured in grams
        recipe_body(portion(nutella, 1, "serving")),  # Nutella has no serving size
        recipe_body(portion(oats, 100), portion(no_calories, 100)),
    ]
    for body in unprocessable:
        assert both(body) == [422, 422], body
    for food_id in (999999, theirs["id"], archived["id"]):
        assert both(recipe_body(portion(oats, 100), {"food_id": food_id, "quantity": "1", "unit": "g"})) == [404, 404]
    # None of the refused saves changed the recipe.
    assert fetch(client, auth_headers, f"/recipes/{recipe['id']}") == recipe
    assert len(fetch(client, auth_headers, "/recipes")) == 1

    full = make_recipe(client, auth_headers, *[portion(oats, 1)] * 50, name="  Chicken\n curry ", servings="1000")
    assert full["name"] == "Chicken curry" and len(full["ingredients"]) == 50
    assert full["notes"] is None and make_recipe(client, auth_headers, portion(oats, 1), notes="  ")["notes"] is None


def test_recipe_serving_must_be_between_a_hundredth_of_a_gram_and_ten_kilos(client, auth_headers, oats):
    def create(*ingredients: dict, **changes):
        return client.post(f"{API}/recipes", json=recipe_body(*ingredients, **changes), headers=auth_headers)

    too_small = create(portion(oats, 1), servings="1000")  # 0.001 g rounds to 0
    assert too_small.status_code == 422 and "less than 0.01 g" in too_small.json()["detail"]
    smallest = create(portion(oats, 5), servings="1000")  # 0.005 g rounds up
    assert smallest.status_code == 201 and smallest.json()["food"]["serving_size"] == 0.01

    too_large = create(portion(oats, 100), servings="1", cooked_weight="10000.01")
    assert too_large.status_code == 422 and "more than 10000 g" in too_large.json()["detail"]
    assert create(*[portion(oats, 10000)] * 3, servings="2").status_code == 422  # 15 kg a serving
    largest = create(portion(oats, 100), servings="1", cooked_weight="10000")
    assert largest.status_code == 201 and largest.json()["food"]["serving_size"] == 10000.0
    assert create(*[portion(oats, 10000)] * 3, servings="3").status_code == 201


@pytest.mark.parametrize(
    ("nutrient", "limit"),
    [
        ("energy_kcal", "900"),
        ("protein_g", "100"),
        ("carbs_g", "100"),
        ("fat_g", "100"),
        ("fiber_g", "100"),
        ("sugar_g", "100"),
        ("saturated_fat_g", "100"),
        ("sodium_mg", "100000"),
    ],
)
def test_recipe_per_100_values_stay_within_what_a_food_allows(client, auth_headers, nutrient, limit):
    """100 g of a food that is at the limit, cooked down to 99.9 g, would be over it."""
    dense = make_food(
        client, auth_headers, name="Dense", serving_size=None, per_100={"energy_kcal": "400", nutrient: limit}
    )
    at_limit = client.post(
        f"{API}/recipes", json=recipe_body(portion(dense, 100), cooked_weight="100"), headers=auth_headers
    )
    assert at_limit.status_code == 201, at_limit.text
    assert at_limit.json()["food"]["per_100"][nutrient] == float(limit)

    over = client.post(
        f"{API}/recipes", json=recipe_body(portion(dense, 100), cooked_weight="99.9"), headers=auth_headers
    )
    assert over.status_code == 422
    assert "cooked weight is too low" in over.json()["detail"]
    replaced = client.put(
        f"{API}/recipes/{at_limit.json()['id']}",
        json=recipe_body(portion(dense, 100), cooked_weight="99.9"),
        headers=auth_headers,
    )
    assert replaced.status_code == 422
    assert len(fetch(client, auth_headers, "/recipes")) == 1


def test_recipe_can_contain_another_recipe_but_not_itself(client, auth_headers, oats, milk):
    base = make_recipe(client, auth_headers, portion(oats, 100), name="Base", servings="2")
    assert base["food"]["serving_size"] == 50.0 and base["food"]["per_100"]["energy_kcal"] == 380.0
    bowl = make_recipe(
        client, auth_headers, portion(base["food"], 1, "serving"), portion(milk, 100, "ml"), name="Bowl", servings="1"
    )
    inner = bowl["ingredients"][0]
    assert (inner["food_name"], inner["amount"], inner["serving_size"]) == ("Base", 50.0, 50.0)
    assert inner["nutrients"]["energy_kcal"] == 190.0 and inner["food"]["recipe_id"] == base["id"]
    assert bowl["totals"]["energy_kcal"] == 254.0 and bowl["total_weight"] == 150.0
    assert bowl["food"]["per_100"]["energy_kcal"] == 169.33  # 254 / 1.5

    itself = client.put(
        f"{API}/recipes/{bowl['id']}",
        json=recipe_body(portion(milk, 100, "ml"), portion(bowl["food"], 10)),
        headers=auth_headers,
    )
    assert itself.status_code == 422 and itself.json()["detail"] == "A recipe cannot contain itself"
    assert fetch(client, auth_headers, f"/recipes/{bowl['id']}") == bowl

    # Ingredients are snapshots, so two recipes may use each other: nothing is followed in a loop.
    base = put(client, auth_headers, f"/recipes/{base['id']}", recipe_body(portion(bowl["food"], 100), name="Base"))
    assert base["totals"]["energy_kcal"] == 169.33
    assert fetch(client, auth_headers, f"/recipes/{bowl['id']}")["totals"]["energy_kcal"] == 254.0


def test_recipe_keeps_its_snapshot_until_it_is_saved_again(client, auth_headers, oats):
    body = recipe_body(portion(oats, 1, "serving"), servings="1")
    recipe = make_recipe(client, auth_headers, **body)
    assert recipe["totals"] == nutrients(energy_kcal=152.0, protein_g=5.2, carbs_g=24.0, fat_g=2.8)

    changes = {"name": "Rolled oats", "serving_size": "50", "per_100": {"energy_kcal": "400", "protein_g": "10"}}
    edited = patch_food(client, auth_headers, oats, changes)
    same = fetch(client, auth_headers, f"/recipes/{recipe['id']}")
    ingredient = same["ingredients"][0]
    assert (ingredient["food_name"], ingredient["serving_size"], ingredient["amount"]) == ("Oats", 40.0, 40.0)
    assert ingredient["nutrients"] == recipe["ingredients"][0]["nutrients"]
    assert ingredient["food"] == edited and ingredient["available"] is True  # the food as it is now
    assert same["totals"] == recipe["totals"] and same["per_serving"] == recipe["per_serving"]
    assert same["food"] == recipe["food"] and same["total_weight"] == 40.0
    assert logged(client, auth_headers, recipe["food"]["id"], 1, unit="serving")["nutrients"]["energy_kcal"] == 152.0

    saved = put(client, auth_headers, f"/recipes/{recipe['id']}", body)
    ingredient = saved["ingredients"][0]
    assert (ingredient["food_name"], ingredient["serving_size"], ingredient["amount"]) == ("Rolled oats", 50.0, 50.0)
    assert saved["totals"] == nutrients(energy_kcal=200.0, protein_g=5.0)  # carbs and fat left the label
    assert saved["total_weight"] == 50.0 and saved["food"]["serving_size"] == 50.0
    assert saved["food"]["per_100"] == nutrients(energy_kcal=400.0, protein_g=10.0)
    assert saved["food"]["complete"] is False
    assert logged(client, auth_headers, recipe["food"]["id"], 1, unit="serving")["nutrients"]["energy_kcal"] == 200.0


def test_archived_ingredient_stays_only_in_a_recipe_that_already_has_it(client, auth_headers, oats, milk):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(milk, 100, "ml"))
    latte = make_recipe(client, auth_headers, portion(milk, 100, "ml"), name="Latte")
    archive_food(client, auth_headers, oats)

    read = fetch(client, auth_headers, f"/recipes/{recipe['id']}")
    assert [i["available"] for i in read["ingredients"]] == [False, True]
    assert read["ingredients"][0]["food"]["id"] == oats["id"]  # archived, and still shown
    assert read["totals"] == recipe["totals"] and read["food"] == recipe["food"]

    with_oats = recipe_body(portion(oats, 1, "serving"), portion(milk, 100, "ml"))
    kept = put(client, auth_headers, f"/recipes/{recipe['id']}", with_oats)
    assert kept["totals"]["energy_kcal"] == 216.0  # 152 + 64: worked out again from the archived food
    assert [i["available"] for i in kept["ingredients"]] == [False, True]

    def refused(response) -> bool:
        return response.status_code == 404 and response.json()["detail"] == "This food was deleted"

    assert refused(client.put(f"{API}/recipes/{latte['id']}", json=with_oats, headers=auth_headers))
    assert refused(client.post(f"{API}/recipes", json=with_oats, headers=auth_headers))
    # Once it is taken out it cannot come back.
    put(client, auth_headers, f"/recipes/{recipe['id']}", recipe_body(portion(milk, 100, "ml")))
    assert refused(client.put(f"{API}/recipes/{recipe['id']}", json=with_oats, headers=auth_headers))


def test_recipe_food_changes_only_through_its_recipe(client, auth_headers, oats):
    recipe = make_recipe(client, auth_headers, portion(oats, 100))
    url = f"{API}/foods/{recipe['food']['id']}"
    assert (
        client.patch(url, json={"name": "Hacked", "per_100": {"energy_kcal": "1"}}, headers=auth_headers).status_code
        == 404
    )
    assert client.delete(url, headers=auth_headers).status_code == 404
    assert fetch(client, auth_headers, f"/recipes/{recipe['id']}") == recipe
    assert fetch(client, auth_headers, f"/foods/{recipe['food']['id']}") == recipe["food"]


def test_log_a_recipe_by_serving_and_by_grams(client, auth_headers, oats, milk, nutella):
    recipe = make_recipe(
        client, auth_headers, portion(oats, 2, "serving"), portion(milk, 300, "ml"), portion(nutella, 15)
    )
    food = recipe["food"]

    serving = logged(client, auth_headers, food["id"], 1, unit="serving", meal="breakfast")
    assert serving == {
        "id": serving["id"],
        "food_id": food["id"],
        "eaten_on": DAY,
        "meal": "breakfast",
        "food_name": "Porridge",
        "brand": None,
        "basis": "g",
        "serving_size": 197.5,
        "quantity": 1.0,
        "unit": "serving",
        "amount": 197.5,
        # per_100 * 1.975: a cent away from the recipe's per_serving for carbs, fat, sugar and more.
        "nutrients": nutrients(
            energy_kcal=288.43,  # 288.429
            protein_g=10.78,  # 10.7835
            carbs_g=35.51,  # 35.5105
            fat_g=10.53,  # 10.52675
            sugar_g=11.42,  # 11.4155
            saturated_fat_g=0.79,
            sodium_mg=3.22,  # 3.21925
        ),
        "per_100": food["per_100"],
    }
    grams = logged(client, auth_headers, food["id"], 250)
    assert grams["amount"] == 250.0 and grams["unit"] == "g"
    assert grams["nutrients"] == nutrients(
        energy_kcal=365.1,
        protein_g=13.65,
        carbs_g=44.95,
        fat_g=13.33,  # 13.325
        sugar_g=14.45,
        saturated_fat_g=1.0,
        sodium_mg=4.08,  # 4.075
    )
    assert log(client, auth_headers, food["id"], 100, unit="ml").status_code == 422
    assert names(fetch(client, auth_headers, "/foods")) == ["Porridge"]  # recently logged


def test_a_logged_recipe_serving_comes_from_the_rounded_food_not_from_per_serving(client, auth_headers, oats):
    """A pot of porridge: 300 g of oats cooked to 2150 g, which is two servings of 1075 g.

    An entry is per_100 * amount / 100 whatever the food is, so with a serving this heavy the
    rounding of the recipe's per-100 values is in it 10.75 times (docs/nutrition-api.md, Recipes).
    """
    recipe = make_recipe(client, auth_headers, portion(oats, 300), servings="2", cooked_weight="2150")
    food = recipe["food"]
    assert recipe["totals"] == nutrients(energy_kcal=1140.0, protein_g=39.0, carbs_g=180.0, fat_g=21.0)
    assert recipe["per_serving"] == nutrients(energy_kcal=570.0, protein_g=19.5, carbs_g=90.0, fat_g=10.5)
    assert food["serving_size"] == 1075.0
    # Totals / 21.5.
    assert food["per_100"] == nutrients(
        energy_kcal=53.02,  # 53.0233
        protein_g=1.81,  # 1.8140
        carbs_g=8.37,  # 8.3721
        fat_g=0.98,  # 0.9767
    )

    one = logged(client, auth_headers, food["id"], 1, unit="serving")
    assert one["amount"] == 1075.0 and one["per_100"] == food["per_100"]
    # per_100 * 10.75: two to four hundredths away from per_serving.
    assert one["nutrients"] == nutrients(
        energy_kcal=569.97,  # 569.965
        protein_g=19.46,  # 19.4575
        carbs_g=89.98,  # 89.9775
        fat_g=10.54,  # 10.535
    )
    # per_100 * 21.5: both servings in one entry are not quite the whole pot either.
    both = logged(client, auth_headers, food["id"], 2, unit="serving")
    assert both["amount"] == 2150.0
    assert both["nutrients"] == nutrients(
        energy_kcal=1139.93,
        protein_g=38.92,  # 38.915
        carbs_g=179.96,  # 179.955
        fat_g=21.07,
    )
    # Changing the entry to one serving works it out the same way as logging one serving does.
    edited = client.patch(f"{API}/log/{both['id']}", json={"quantity": "1"}, headers=auth_headers)
    assert edited.status_code == 200 and edited.json()["nutrients"] == one["nutrients"]


@pytest.mark.parametrize(
    ("grams", "servings", "cooked_weight", "kcal_apart"),
    [
        (300, "2", "2150", "0.03"),  # the pot of porridge above
        (100, "3", None, "0.02"),  # a serving of 33.33 g: here it is the rounding of the serving size
        (7, "1", "10000", "0.4"),  # the largest serving there is: 26.6 kcal a serving, logged as 27
        (1, "10", "100000", "0.38"),  # 0.0038 kcal per 100 g is kept as 0, so a serving is logged as 0 kcal
    ],
)
def test_a_logged_recipe_serving_is_as_close_to_per_serving_as_the_contract_says(
    client, auth_headers, oats, grams, servings, cooked_weight, kcal_apart
):
    """At most 0.01 + 0.00005 * (serving size + per-100 value) apart for each nutrient."""
    recipe = make_recipe(client, auth_headers, portion(oats, grams), servings=servings, cooked_weight=cooked_weight)
    food = recipe["food"]
    serving = logged(client, auth_headers, food["id"], 1, unit="serving")

    def apart(nutrient: str) -> Decimal:
        return abs(Decimal(str(serving["nutrients"][nutrient])) - Decimal(str(recipe["per_serving"][nutrient])))

    assert apart("energy_kcal") == Decimal(kcal_apart)
    for nutrient in ("energy_kcal", "protein_g", "carbs_g", "fat_g"):
        size_and_value = Decimal(str(food["serving_size"])) + Decimal(str(food["per_100"][nutrient]))
        assert apart(nutrient) <= Decimal("0.01") + Decimal("0.00005") * size_and_value, nutrient


def test_replacing_a_recipe_keeps_its_food(client, auth_headers, oats, milk):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), cooked_weight="90", notes="Old")
    food_id = recipe["food"]["id"]
    star(client, auth_headers, recipe["food"])
    meal = make_meal(client, auth_headers, portion(recipe["food"], 1, "serving"))
    entry = logged(client, auth_headers, food_id, 1, unit="serving")
    assert entry["nutrients"]["energy_kcal"] == 190.0 and entry["amount"] == 45.0

    body = {"name": "Milky oats", "servings": "1", "ingredients": [portion(milk, 200, "ml"), portion(oats, 50)]}
    replaced = put(client, auth_headers, f"/recipes/{recipe['id']}", body)
    assert replaced["id"] == recipe["id"] and replaced["food"]["id"] == food_id
    assert (replaced["name"], replaced["servings"]) == ("Milky oats", 1.0)
    assert replaced["cooked_weight"] is None and replaced["notes"] is None  # everything is replaced
    assert [i["food_name"] for i in replaced["ingredients"]] == ["Milk", "Oats"]
    assert recipe["ingredients"][0]["id"] not in [i["id"] for i in replaced["ingredients"]]
    assert replaced["totals"]["energy_kcal"] == 318.0 and replaced["total_weight"] == 250.0
    assert replaced["food"]["name"] == "Milky oats" and replaced["food"]["serving_size"] == 250.0
    assert replaced["food"]["per_100"]["energy_kcal"] == 127.2
    assert replaced["food"]["is_saved"] is True and replaced["food"]["recipe_id"] == recipe["id"]
    assert fetch(client, auth_headers, "/recipes") == [replaced]
    assert names(fetch(client, auth_headers, "/foods", scope="recipes")) == ["Milky oats"]

    # What points at the food follows it: the saved meal now, the old log entry never.
    item = fetch(client, auth_headers, f"/saved-meals/{meal['id']}")["items"][0]
    assert (item["food_name"], item["amount"], item["nutrients"]["energy_kcal"]) == ("Milky oats", 250.0, 318.0)
    day = fetch(client, auth_headers, "/log", date=DAY)
    assert day["entries"] == [entry]

    # A save that changes only an amount still counts as an update.
    body["ingredients"][1] = portion(oats, 60)
    again = put(client, auth_headers, f"/recipes/{recipe['id']}", body)
    assert datetime.fromisoformat(again["updated_at"]) > datetime.fromisoformat(replaced["updated_at"])
    assert again["totals"]["energy_kcal"] == 356.0


def test_recipes_are_listed_by_name(client, auth_headers, oats):
    for name in ("banana bread", "Zucchini soup", "Apple pie", "apple pie"):
        make_recipe(client, auth_headers, portion(oats, 100), name=name)
    listed = fetch(client, auth_headers, "/recipes")
    assert [r["name"] for r in listed] == ["Apple pie", "apple pie", "banana bread", "Zucchini soup"]
    assert listed[0]["id"] < listed[1]["id"]


def test_deleting_a_recipe_archives_its_food(client, auth_headers, oats):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), servings="1")
    food = recipe["food"]
    star(client, auth_headers, food)
    meal = make_meal(client, auth_headers, portion(food, 1, "serving"), portion(oats, 10))
    wrap = make_recipe(client, auth_headers, portion(food, 50), name="Wrap")
    entry = logged(client, auth_headers, food["id"], 1, unit="serving")

    url = f"{API}/recipes/{recipe['id']}"
    assert client.delete(url, headers=auth_headers).status_code == 204
    assert client.delete(url, headers=auth_headers).status_code == 404
    assert client.get(url, headers=auth_headers).status_code == 404
    assert client.put(url, json=recipe_body(portion(oats, 100)), headers=auth_headers).status_code == 404
    assert [r["name"] for r in fetch(client, auth_headers, "/recipes")] == ["Wrap"]

    # The food is gone from everything that lists or logs foods.
    assert client.get(f"{API}/foods/{food['id']}", headers=auth_headers).status_code == 404
    assert names(fetch(client, auth_headers, "/foods", q="porridge")) == []
    assert names(fetch(client, auth_headers, "/foods", scope="recipes")) == ["Wrap"]
    assert fetch(client, auth_headers, "/foods", scope="saved") == []
    assert names(fetch(client, auth_headers, "/foods")) == []  # recently logged
    assert log(client, auth_headers, food["id"], 100).status_code == 404
    assert client.put(f"{API}/foods/{food['id']}/saved", headers=auth_headers).status_code == 404
    assert client.delete(f"{API}/foods/{food['id']}/saved", headers=auth_headers).status_code == 204

    # What was logged stays, and what uses the recipe shows it as unavailable.
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == [entry]
    item = fetch(client, auth_headers, f"/saved-meals/{meal['id']}")["items"][0]
    assert item["available"] is False and item["food"]["id"] == food["id"]
    assert item["food"]["recipe_id"] == recipe["id"]
    assert item["food"]["archived"] is True
    result = log_meal(client, auth_headers, meal).json()
    assert result["skipped"] == [{"food_name": "Porridge", "reason": "This recipe was deleted"}]
    ingredient = fetch(client, auth_headers, f"/recipes/{wrap['id']}")["ingredients"][0]
    assert ingredient["available"] is False and ingredient["nutrients"]["energy_kcal"] == 190.0
    # In the recipe that uses it, the deleted recipe's food is marked archived and keeps its recipe id.
    assert (ingredient["food"]["archived"], ingredient["food"]["recipe_id"]) == (True, recipe["id"])
    assert fetch(client, auth_headers, f"/foods/{oats['id']}") == oats


# --- Saved meals ---


def test_saved_meal_is_worked_out_from_the_foods_as_they_are_now(client, auth_headers, oats, milk, nutella):
    meal = make_meal(
        client,
        auth_headers,
        portion(oats, "1.5", "serving"),
        portion(milk, 200, "ml"),
        portion(nutella, 15),
        name=" My\n usual  ",
    )
    assert meal["name"] == "My usual" and datetime.fromisoformat(meal["updated_at"]).tzinfo is not None
    first, second, third = meal["items"]
    assert first == {
        "id": first["id"],
        "food_id": oats["id"],
        "food": oats,
        "food_name": "Oats",
        "brand": None,
        "basis": "g",
        "serving_size": 40.0,
        "quantity": 1.5,
        "unit": "serving",
        "amount": 60.0,
        "nutrients": nutrients(energy_kcal=228.0, protein_g=7.8, carbs_g=36.0, fat_g=4.2),
        "available": True,
    }
    assert (second["food_name"], second["basis"], second["amount"]) == ("Milk", "ml", 200.0)
    assert second["nutrients"] == nutrients(energy_kcal=128.0, protein_g=6.8, carbs_g=9.6, fat_g=7.2, sugar_g=9.6)
    assert (third["food_name"], third["brand"], third["nutrients"]) == ("Nutella", "Ferrero", NUTELLA_15G)
    # No item has fibre, so it is null; oats count as 0 g sugar.
    assert meal["totals"] == nutrients(
        energy_kcal=436.85,  # 228 + 128 + 80.85
        protein_g=15.55,  # 7.8 + 6.8 + 0.95
        carbs_g=54.23,  # 36 + 9.6 + 8.63
        fat_g=16.04,  # 4.2 + 7.2 + 4.64
        sugar_g=18.05,  # 9.6 + 8.45
        saturated_fat_g=1.59,
        sodium_mg=6.45,
    )
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}") == meal
    assert fetch(client, auth_headers, "/saved-meals") == [meal]

    # Items are references: an edited food changes the meal straight away.
    changes = {"name": "Rolled oats", "serving_size": "50", "per_100": {"energy_kcal": "400", "protein_g": "10"}}
    edited = patch_food(client, auth_headers, oats, changes)
    now = fetch(client, auth_headers, f"/saved-meals/{meal['id']}")
    item = now["items"][0]
    assert (item["food_name"], item["serving_size"], item["amount"]) == ("Rolled oats", 50.0, 75.0)
    assert item["nutrients"] == nutrients(energy_kcal=300.0, protein_g=7.5) and item["food"] == edited
    assert now["totals"]["energy_kcal"] == 508.85 and now["totals"]["carbs_g"] == 18.23
    assert now["updated_at"] == meal["updated_at"]


def test_saved_meal_validation(client, auth_headers, oats, nutella, off):  # noqa: F811
    off.products["12345670"] = {"status": "success", "product": copy.deepcopy(NUTELLA["product"]) | {"nutriments": {}}}
    no_calories = scan(client, auth_headers, "12345670")
    theirs = make_food(client, headers_for(client, "other@example.com"), name="Their food")
    archived = make_food(client, auth_headers, name="Archived")
    archive_food(client, auth_headers, archived)
    meal = make_meal(client, auth_headers, portion(oats, 100))
    base = meal_body(portion(oats, 100))

    def both(body: dict) -> list[int]:
        created = client.post(f"{API}/saved-meals", json=body, headers=auth_headers)
        replaced = client.put(f"{API}/saved-meals/{meal['id']}", json=body, headers=auth_headers)
        return [created.status_code, replaced.status_code]

    unprocessable = [
        {"name": "No items"},
        base | {"name": ""},
        base | {"name": "\t "},
        base | {"name": "x" * 201},
        base | {"items": []},
        base | {"items": [portion(oats, 1)] * 51},
        meal_body(portion(oats, 0)),
        meal_body(portion(oats, 10001)),
        meal_body(portion(oats, 1, "cup")),
        meal_body(portion(oats, 100, "ml")),
        meal_body(portion(nutella, 1, "serving")),
        meal_body(portion(oats, 100), portion(no_calories, 100)),
    ]
    for body in unprocessable:
        assert both(body) == [422, 422], body
    for food_id in (999999, theirs["id"], archived["id"]):
        assert both(meal_body(portion(oats, 100), {"food_id": food_id, "quantity": "1", "unit": "g"})) == [404, 404]
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}") == meal
    assert len(fetch(client, auth_headers, "/saved-meals")) == 1
    assert len(make_meal(client, auth_headers, *[portion(oats, 1)] * 50)["items"]) == 50


def test_items_that_cannot_be_logged_are_unavailable_and_skipped(client, auth_headers, oats, milk, nutella, off, db):  # noqa: F811
    rice = make_food(client, auth_headers, name="Rice", serving_size=None, per_100={"energy_kcal": "130"})
    bread = make_food(client, auth_headers, name="Bread", per_100={"energy_kcal": "250", "protein_g": "9"})
    meal = make_meal(
        client,
        auth_headers,
        portion(oats, 1, "serving"),
        portion(milk, 200, "ml"),
        portion(nutella, 15),
        portion(rice, 100),
        portion(bread, 50),
    )
    assert all(i["available"] for i in meal["items"]) and meal["totals"]["energy_kcal"] == 615.85

    patch_food(client, auth_headers, oats, {"serving_size": None})  # the serving size is removed
    patch_food(client, auth_headers, milk, {"basis": "g"})  # the unit no longer fits
    remove_calories(client, auth_headers, off, db, nutella)
    archive_food(client, auth_headers, rice)

    for read in (
        fetch(client, auth_headers, f"/saved-meals/{meal['id']}"),
        fetch(client, auth_headers, "/saved-meals")[0],
    ):
        items = read["items"]
        assert [i["available"] for i in items] == [False, False, False, False, True]
        for item in items[:4]:
            assert item["amount"] is None and item["nutrients"] == nutrients()
        # What was saved and the food as it is now are still shown.
        assert [(i["quantity"], i["unit"]) for i in items[:2]] == [(1.0, "serving"), (200.0, "ml")]
        assert items[0]["serving_size"] is None and items[1]["basis"] == "g"
        assert items[3]["food"]["id"] == rice["id"] and items[3]["food_name"] == "Rice"
        assert items[4]["amount"] == 50.0
        assert read["totals"] == items[4]["nutrients"] == nutrients(energy_kcal=125.0, protein_g=4.5)

    response = log_meal(client, auth_headers, meal)
    assert response.status_code == 201, response.text
    result = response.json()
    assert [e["food_name"] for e in result["entries"]] == ["Bread"]
    assert [s["food_name"] for s in result["skipped"]] == ["Oats", "Milk", "Nutella", "Rice"]
    reasons = [s["reason"] for s in result["skipped"]]
    assert "no serving size" in reasons[0] and "measured in g" in reasons[1]
    assert "no calorie information" in reasons[2] and reasons[3] == "This food was deleted"
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == result["entries"]

    # With nothing left to log it is an error, and nothing is logged.
    archive_food(client, auth_headers, bread)
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}")["totals"] == nutrients()
    nothing = log_meal(client, auth_headers, meal)
    assert nothing.status_code == 422 and "None of the foods" in nothing.json()["detail"]
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == result["entries"]


def test_replacing_a_saved_meal(client, auth_headers, oats, milk):
    meal = make_meal(client, auth_headers, portion(oats, 1, "serving"), portion(milk, 200, "ml"))
    other = make_meal(client, auth_headers, portion(oats, 10), name="Other")
    archive_food(client, auth_headers, milk)

    # The archived food may stay, also with another portion; it stays unavailable.
    body = meal_body(portion(milk, 3, "serving"), portion(oats, 2, "serving"), portion(oats, 10), name="Renamed")
    replaced = put(client, auth_headers, f"/saved-meals/{meal['id']}", body)
    assert replaced["id"] == meal["id"] and replaced["name"] == "Renamed"
    assert [(i["food_id"], i["quantity"], i["unit"], i["available"]) for i in replaced["items"]] == [
        (milk["id"], 3.0, "serving", False),
        (oats["id"], 2.0, "serving", True),
        (oats["id"], 10.0, "g", True),
    ]
    assert not {i["id"] for i in meal["items"]} & {i["id"] for i in replaced["items"]}
    assert replaced["totals"]["energy_kcal"] == 342.0  # 304 + 38
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}") == replaced

    def refused(response) -> bool:
        return response.status_code == 404 and response.json()["detail"] == "This food was deleted"

    with_milk = meal_body(portion(oats, 10), portion(milk, 100, "ml"))
    assert refused(client.put(f"{API}/saved-meals/{other['id']}", json=with_milk, headers=auth_headers))
    assert refused(client.post(f"{API}/saved-meals", json=with_milk, headers=auth_headers))
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}") == replaced

    # A save that changes only the items still counts as an update; once the food is out it cannot come back.
    without = put(client, auth_headers, f"/saved-meals/{meal['id']}", meal_body(portion(oats, 10), name="Renamed"))
    assert datetime.fromisoformat(without["updated_at"]) > datetime.fromisoformat(replaced["updated_at"])
    assert refused(client.put(f"{API}/saved-meals/{meal['id']}", json=with_milk, headers=auth_headers))
    assert client.put(f"{API}/saved-meals/999999", json=body, headers=auth_headers).status_code == 404


def test_logging_a_saved_meal_makes_the_entries_logging_each_food_would(client, auth_headers, oats, milk, nutella, db):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(milk, 100, "ml"), servings="3")
    portions = [
        (oats, "1.5", "serving"),
        (recipe["food"], "0.25", "serving"),  # a quarter of 66.67 g: the amount is rounded before the totals
        (milk, 200, "ml"),
        (nutella, 15, "g"),
        (oats, "33.33", "g"),
    ]
    meal = make_meal(client, auth_headers, *[portion(*p) for p in portions])
    when = {"eaten_on": "2026-12-05", "meal": "dinner"}
    direct = [
        logged(client, auth_headers, food["id"], quantity, unit=unit, **when) for food, quantity, unit in portions
    ]

    response = client.post(f"{API}/saved-meals/{meal['id']}/log", json=when, headers=auth_headers)
    assert response.status_code == 201, response.text
    result = response.json()
    assert result["skipped"] == []

    def without_id(entry: dict) -> dict:
        return {key: value for key, value in entry.items() if key != "id"}

    assert [without_id(e) for e in result["entries"]] == [without_id(e) for e in direct]
    assert result["entries"][1]["amount"] == 16.67 and result["entries"][1]["nutrients"]["energy_kcal"] == 37.01
    ids = [e["id"] for e in result["entries"]]
    assert ids == sorted(ids) and not set(ids) & {e["id"] for e in direct}

    # The stored rows match too, the per-100 snapshot included.
    db.expire_all()

    def stored(entry: dict) -> dict:
        row = db.get(FoodLogEntry, entry["id"])
        return {c.key: getattr(row, c.key) for c in FoodLogEntry.__table__.columns if c.key not in ("id", "created_at")}

    assert [stored(e) for e in result["entries"]] == [stored(e) for e in direct]
    assert stored(result["entries"][3])["per100_energy_kcal"] == Decimal("539.00")

    # One entry per item, in the meal's order, on the day and in the slot asked for.
    day = fetch(client, auth_headers, "/log", date="2026-12-05")
    assert [e["id"] for e in day["entries"]] == [e["id"] for e in direct] + ids
    assert day["meals"][2]["entry_count"] == 10 and fetch(client, auth_headers, "/log", date=DAY)["entries"] == []
    # An entry made this way is a normal one: it can be edited and deleted.
    edited = client.patch(f"{API}/log/{ids[0]}", json={"quantity": "1"}, headers=auth_headers)
    assert edited.status_code == 200 and edited.json()["nutrients"]["energy_kcal"] == 152.0
    assert client.delete(f"{API}/log/{ids[1]}", headers=auth_headers).status_code == 204

    for bad in ({"eaten_on": "1999-12-31", "meal": "dinner"}, {"eaten_on": DAY, "meal": "brunch"}, {"meal": "dinner"}):
        assert client.post(f"{API}/saved-meals/{meal['id']}/log", json=bad, headers=auth_headers).status_code == 422
    assert client.post(f"{API}/saved-meals/999999/log", json=when, headers=auth_headers).status_code == 404


def test_logging_a_saved_meal_is_all_or_nothing(client, auth_headers, oats, milk, monkeypatch):
    meal = make_meal(client, auth_headers, portion(oats, 100), portion(milk, 100, "ml"), portion(oats, 50))
    build = nutrition_service.new_entry
    built = []

    def fail_on_the_third(*args, **kwargs):
        built.append(1)
        if len(built) == 3:
            raise UnprocessableError("The third entry cannot be made")
        return build(*args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(nutrition_service, "new_entry", fail_on_the_third)
        assert log_meal(client, auth_headers, meal).status_code == 422
    assert len(built) == 3
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == []
    assert len(log_meal(client, auth_headers, meal).json()["entries"]) == 3


def test_saved_meal_from_log(client, auth_headers, oats, milk, nutella, db):
    lunch = [
        logged(client, auth_headers, nutella["id"], 15),
        logged(client, auth_headers, oats["id"], 1, unit="serving"),
        logged(client, auth_headers, milk["id"], 200, unit="ml"),
        logged(client, auth_headers, oats["id"], 50),
    ]
    logged(client, auth_headers, milk["id"], 100, unit="ml", meal="breakfast")
    logged(client, auth_headers, oats["id"], 10, eaten_on="2026-12-02")

    def from_log(**changes):
        body = {"name": "  Usual\nlunch ", "eaten_on": DAY, "meal": "lunch"} | changes
        return client.post(f"{API}/saved-meals/from-log", json=body, headers=auth_headers)

    response = from_log()
    assert response.status_code == 201, response.text
    meal = response.json()
    assert meal["name"] == "Usual lunch"
    # The entries of that slot on that day, in the order they were logged.
    assert [(i["food_id"], i["quantity"], i["unit"]) for i in meal["items"]] == [
        (nutella["id"], 15.0, "g"),
        (oats["id"], 1.0, "serving"),
        (milk["id"], 200.0, "ml"),
        (oats["id"], 50.0, "g"),
    ]
    assert [i["nutrients"] for i in meal["items"]] == [e["nutrients"] for e in lunch]
    assert meal["totals"]["energy_kcal"] == 550.85  # 80.85 + 152 + 128 + 190
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}") == meal
    breakfast = from_log(meal="breakfast").json()
    assert [(i["food_id"], i["quantity"]) for i in breakfast["items"]] == [(milk["id"], 100.0)]

    # Entries that could not be logged again as entered are left out.
    archive_food(client, auth_headers, milk)  # archived
    patch_food(client, auth_headers, oats, {"serving_size": None})  # "1 serving" no longer fits; 50 g does
    db.execute(delete(Food).where(Food.id == nutella["id"]))  # gone
    db.commit()
    db.expire_all()
    left = from_log(name="What is left")
    assert left.status_code == 201, left.text
    assert [(i["food_id"], i["quantity"], i["unit"]) for i in left.json()["items"]] == [(oats["id"], 50.0, "g")]

    patch_food(client, auth_headers, oats, {"basis": "ml"})  # now the 50 g does not fit either
    nothing_left = from_log()
    assert nothing_left.status_code == 422 and "can be logged again" in nothing_left.json()["detail"]
    empty_slot = from_log(meal="dinner")
    assert empty_slot.status_code == 422 and "Nothing is logged" in empty_slot.json()["detail"]
    assert from_log(eaten_on="2026-12-03").status_code == 422
    for bad in ({"name": " "}, {"eaten_on": "1999-12-31"}, {"meal": "brunch"}, {"name": "x" * 201}):
        assert from_log(**bad).status_code == 422, bad
    assert [m["name"] for m in fetch(client, auth_headers, "/saved-meals")] == [
        "Usual lunch",
        "Usual lunch",
        "What is left",
    ]
    assert len(fetch(client, auth_headers, "/log", date=DAY)["entries"]) == 5  # the log itself is untouched


def test_saved_meal_from_log_holds_at_most_fifty_items(client, auth_headers, oats):
    for _ in range(50):
        logged(client, auth_headers, oats["id"], 1, meal="snack")
    body = {"name": "Grazing", "eaten_on": DAY, "meal": "snack"}
    full = client.post(f"{API}/saved-meals/from-log", json=body, headers=auth_headers)
    assert full.status_code == 201 and len(full.json()["items"]) == 50
    # It can still be edited: SavedMealWrite takes fifty items.
    items = [{"food_id": i["food_id"], "quantity": i["quantity"], "unit": i["unit"]} for i in full.json()["items"]]
    assert (
        client.put(f"{API}/saved-meals/{full.json()['id']}", json=meal_body(*items), headers=auth_headers).status_code
        == 200
    )

    logged(client, auth_headers, oats["id"], 1, meal="snack")
    too_many = client.post(f"{API}/saved-meals/from-log", json=body, headers=auth_headers)
    assert too_many.status_code == 422 and "up to 50 foods" in too_many.json()["detail"]
    assert len(fetch(client, auth_headers, "/saved-meals")) == 1


def test_saved_meals_are_listed_by_name_and_deleted(client, auth_headers, oats):
    for name in ("lunch box", "Zebra cake", "Breakfast", "breakfast"):
        make_meal(client, auth_headers, portion(oats, 100), name=name)
    listed = fetch(client, auth_headers, "/saved-meals")
    assert [m["name"] for m in listed] == ["Breakfast", "breakfast", "lunch box", "Zebra cake"]
    assert listed[0]["id"] < listed[1]["id"]

    meal = listed[2]
    entries = log_meal(client, auth_headers, meal).json()["entries"]
    url = f"{API}/saved-meals/{meal['id']}"
    assert client.delete(url, headers=auth_headers).status_code == 204
    assert client.delete(url, headers=auth_headers).status_code == 404
    assert client.get(url, headers=auth_headers).status_code == 404
    assert client.put(url, json=meal_body(portion(oats, 1)), headers=auth_headers).status_code == 404
    assert log_meal(client, auth_headers, meal).status_code == 404
    assert [m["name"] for m in fetch(client, auth_headers, "/saved-meals")] == ["Breakfast", "breakfast", "Zebra cake"]
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == entries  # what was logged from it is kept
    assert fetch(client, auth_headers, f"/foods/{oats['id']}") == oats


# --- The archived mark ---


def test_a_deleted_food_is_marked_archived_inside_a_recipe_and_a_saved_meal(client, auth_headers, oats, milk):
    oats_and_milk = [portion(oats, 1, "serving"), portion(milk, 100, "ml")]
    recipe = make_recipe(client, auth_headers, *oats_and_milk)
    meal = make_meal(client, auth_headers, *oats_and_milk)
    assert [i["food"]["archived"] for i in recipe["ingredients"] + meal["items"]] == [False] * 4
    archive_food(client, auth_headers, oats)
    gone = oats | {"archived": True}  # nothing else about the food changed

    for read in (fetch(client, auth_headers, f"/recipes/{recipe['id']}"), fetch(client, auth_headers, "/recipes")[0]):
        assert [(i["food"]["archived"], i["available"]) for i in read["ingredients"]] == [(True, False), (False, True)]
        assert read["ingredients"][0]["food"] == gone
        assert read["food"]["archived"] is False  # the recipe itself was not deleted
    for read in (
        fetch(client, auth_headers, f"/saved-meals/{meal['id']}"),
        fetch(client, auth_headers, "/saved-meals")[0],
    ):
        assert [(i["food"]["archived"], i["available"]) for i in read["items"]] == [(True, False), (False, True)]
        assert read["items"][0]["food"] == gone

    # Saving either of them again with the deleted food still in it answers the same way.
    kept = put(client, auth_headers, f"/recipes/{recipe['id']}", recipe_body(*oats_and_milk))
    assert [i["food"]["archived"] for i in kept["ingredients"]] == [True, False]
    kept = put(client, auth_headers, f"/saved-meals/{meal['id']}", meal_body(*oats_and_milk))
    assert [i["food"]["archived"] for i in kept["items"]] == [True, False]


def test_archived_tells_a_deleted_food_from_one_that_only_lost_its_serving_size(client, auth_headers, oats):
    recipe = make_recipe(client, auth_headers, portion(oats, 2, "serving"))
    meal = make_meal(client, auth_headers, portion(oats, 2, "serving"))
    edited = patch_food(client, auth_headers, oats, {"serving_size": None})

    def ingredient_now() -> dict:
        return fetch(client, auth_headers, f"/recipes/{recipe['id']}")["ingredients"][0]

    def item_now() -> dict:
        return fetch(client, auth_headers, f"/saved-meals/{meal['id']}")["items"][0]

    # Without a serving size the item cannot be logged, and the ingredient keeps the serving it was saved with.
    ingredient, item = ingredient_now(), item_now()
    assert (ingredient["available"], ingredient["serving_size"], ingredient["food"]["archived"]) == (True, 40.0, False)
    assert (item["available"], item["serving_size"], item["food"]["archived"]) == (False, None, False)

    archive_food(client, auth_headers, oats)
    gone = edited | {"archived": True}
    # The item was unavailable before, so only its food's `archived` says that the food was deleted.
    assert item_now() == item | {"food": gone}
    assert ingredient_now() == ingredient | {"food": gone, "available": False}


def test_a_deleted_ingredient_that_lost_its_serving_size_is_kept_by_its_stored_amount(client, auth_headers, oats, milk):
    """What the recipe editor sends for such an ingredient: the amount the recipe has stored, in the food's unit."""
    oats_and_milk = [portion(oats, 2, "serving"), portion(milk, 100, "ml")]
    recipe = make_recipe(client, auth_headers, *oats_and_milk)
    patch_food(client, auth_headers, oats, {"serving_size": None})
    archive_food(client, auth_headers, oats)
    url = f"/recipes/{recipe['id']}"
    read = fetch(client, auth_headers, url)
    stored = read["ingredients"][0]
    assert (stored["quantity"], stored["unit"], stored["amount"], stored["basis"]) == (2.0, "serving", 80.0, "g")
    assert (stored["serving_size"], stored["food"]["serving_size"], stored["food"]["archived"]) == (40.0, None, True)
    assert read["totals"] == recipe["totals"]  # the recipe still counts the 80 g it was saved with

    # Saving works the ingredient out again from the food as it was deleted, and that has no serving size.
    response = client.put(f"{API}{url}", json=recipe_body(*oats_and_milk), headers=auth_headers)
    assert response.status_code == 422
    assert response.json()["detail"] == "This food has no serving size; log it in grams or millilitres"
    assert fetch(client, auth_headers, url) == read

    # The stored amount in the food's own unit is the same portion, and it is accepted.
    kept = put(client, auth_headers, url, recipe_body(portion(oats, stored["amount"]), portion(milk, 100, "ml")))
    again = kept["ingredients"][0]
    assert (again["quantity"], again["unit"], again["amount"]) == (80.0, "g", 80.0)
    assert again["nutrients"] == stored["nutrients"]
    assert (again["available"], again["food"]["archived"]) == (False, True)
    assert kept["totals"] == recipe["totals"] and kept["food"] == recipe["food"]


def test_a_food_the_user_can_log_is_never_marked_archived(client, auth_headers, oats, nutella):
    """Deleted foods are left out wherever foods are made, found, read or listed, so `archived` is false there."""
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(nutella, 15))
    dish = recipe["food"]
    old_food = make_food(client, auth_headers, name="Old oats")
    old_recipe = make_recipe(client, auth_headers, portion(oats, 50), name="Old porridge")
    for food in (oats, nutella, dish, old_food, old_recipe["food"]):
        star(client, auth_headers, food)
        logged(client, auth_headers, food["id"], 10)
    archive_food(client, auth_headers, old_food)
    client.delete(f"{API}/recipes/{old_recipe['id']}", headers=auth_headers)  # the searches below show both are gone

    def not_archived(foods: list[dict], *expected: str) -> None:
        assert [(f["name"], f["archived"]) for f in foods] == [(name, False) for name in expected]

    # A new food, an edited one, a starred one, foods read by id and foods found by barcode.
    fresh = make_food(client, auth_headers, name="Fresh", barcode="12345678")
    not_archived([fresh], "Fresh")
    not_archived([patch_food(client, auth_headers, fresh, {"brand": "Acme"})], "Fresh")
    not_archived([star(client, auth_headers, fresh)], "Fresh")
    by_id = [fetch(client, auth_headers, f"/foods/{food['id']}") for food in (fresh, nutella, dish)]
    not_archived(by_id, "Fresh", "Nutella", "Porridge")
    not_archived([scan(client, auth_headers, code) for code in ("12345678", NUTELLA_CODE)], "Fresh", "Nutella")

    # Search in every scope: the two deleted foods are in none of them.
    not_archived(fetch(client, auth_headers, "/foods", q="o"), "Oats", "Porridge", "Nutella")
    not_archived(fetch(client, auth_headers, "/foods"), "Porridge", "Nutella", "Oats")  # recently logged
    not_archived(fetch(client, auth_headers, "/foods", scope="saved"), "Fresh", "Nutella", "Oats", "Porridge")
    not_archived(fetch(client, auth_headers, "/foods", scope="custom"), "Fresh", "Oats")
    not_archived(fetch(client, auth_headers, "/foods", scope="recipes"), "Porridge")

    # A recipe's own food, and the foods inside a recipe and a saved meal.
    meal = make_meal(client, auth_headers, portion(dish, 1, "serving"), portion(oats, 10))
    for read in (
        recipe,
        fetch(client, auth_headers, f"/recipes/{recipe['id']}"),
        fetch(client, auth_headers, "/recipes")[0],
    ):
        not_archived([read["food"]], "Porridge")
        not_archived([i["food"] for i in read["ingredients"]], "Oats", "Nutella")
    for read in (
        meal,
        fetch(client, auth_headers, f"/saved-meals/{meal['id']}"),
        fetch(client, auth_headers, "/saved-meals")[0],
    ):
        not_archived([i["food"] for i in read["items"]], "Porridge", "Oats")


# --- Ownership, bad input and races ---


def test_library_needs_login(client):
    body = {"name": "X", "servings": "1", "ingredients": [], "items": [], "eaten_on": DAY, "meal": "lunch"}
    calls = [
        ("get", "/foods/1"),
        ("put", "/foods/1/saved"),
        ("delete", "/foods/1/saved"),
        ("get", "/recipes"),
        ("post", "/recipes"),
        ("get", "/recipes/1"),
        ("put", "/recipes/1"),
        ("delete", "/recipes/1"),
        ("get", "/saved-meals"),
        ("post", "/saved-meals"),
        ("post", "/saved-meals/from-log"),
        ("get", "/saved-meals/1"),
        ("put", "/saved-meals/1"),
        ("delete", "/saved-meals/1"),
        ("post", "/saved-meals/1/log"),
    ]
    for method, path in calls:
        kwargs = {"json": body} if method in ("post", "put") else {}
        assert getattr(client, method)(f"{API}{path}", **kwargs).status_code == 401, (method, path)


def test_another_user_sees_and_changes_none_of_it(client, auth_headers, oats, nutella):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(nutella, 15))
    dish = recipe["food"]
    meal = make_meal(client, auth_headers, portion(oats, 1, "serving"), portion(dish, 1, "serving"))
    for food in (oats, dish, nutella):
        star(client, auth_headers, food)
    entry = logged(client, auth_headers, dish["id"], 1, unit="serving")
    when = {"eaten_on": DAY, "meal": "lunch"}

    other = headers_for(client, "other@example.com")
    assert fetch(client, other, "/recipes") == [] and fetch(client, other, "/saved-meals") == []
    for scope in ("saved", "custom", "recipes"):
        assert fetch(client, other, "/foods", scope=scope) == []
    assert fetch(client, other, "/foods", q="porridge") == [] and fetch(client, other, "/foods", q="oats") == []
    assert fetch(client, other, f"/foods/{nutella['id']}")["is_saved"] is False

    not_found = [
        client.get(f"{API}/recipes/{recipe['id']}", headers=other),
        client.put(f"{API}/recipes/{recipe['id']}", json=recipe_body(portion(nutella, 15)), headers=other),
        client.delete(f"{API}/recipes/{recipe['id']}", headers=other),
        client.get(f"{API}/saved-meals/{meal['id']}", headers=other),
        client.put(f"{API}/saved-meals/{meal['id']}", json=meal_body(portion(nutella, 15)), headers=other),
        client.delete(f"{API}/saved-meals/{meal['id']}", headers=other),
        client.post(f"{API}/saved-meals/{meal['id']}/log", json=when, headers=other),
    ]
    for food in (oats, dish):
        not_found += [
            client.get(f"{API}/foods/{food['id']}", headers=other),
            client.put(f"{API}/foods/{food['id']}/saved", headers=other),
            log(client, other, food["id"], 10),
            # Another user's food, or their recipe, cannot be put in a recipe or a saved meal.
            client.post(f"{API}/recipes", json=recipe_body(portion(nutella, 15), portion(food, 10)), headers=other),
            client.post(f"{API}/saved-meals", json=meal_body(portion(nutella, 15), portion(food, 10)), headers=other),
        ]
    assert [r.status_code for r in not_found] == [404] * len(not_found)
    assert client.delete(f"{API}/foods/{oats['id']}/saved", headers=other).status_code == 204  # and removes nothing
    from_log = client.post(f"{API}/saved-meals/from-log", json={"name": "Theirs", **when}, headers=other)
    assert from_log.status_code == 422  # the other user logged nothing that day
    their_recipe = make_recipe(client, other, portion(nutella, 15))
    assert (
        client.put(
            f"{API}/recipes/{their_recipe['id']}", json=recipe_body(portion(dish, 10)), headers=other
        ).status_code
        == 404
    )
    assert fetch(client, other, "/log", date=DAY)["entries"] == []

    # Nothing of the owner's changed.
    assert fetch(client, auth_headers, f"/recipes/{recipe['id']}")["totals"] == recipe["totals"]
    assert fetch(client, auth_headers, f"/saved-meals/{meal['id']}")["totals"] == meal["totals"]
    assert names(fetch(client, auth_headers, "/foods", scope="saved")) == ["Nutella", "Oats", "Porridge"]
    assert fetch(client, auth_headers, "/log", date=DAY)["entries"] == [entry]
    assert [r["id"] for r in fetch(client, other, "/recipes")] == [their_recipe["id"]]


@pytest.mark.parametrize("missing", [0, -1, 2**31, 2**63, 10**30])
def test_an_id_that_cannot_exist_is_not_found(client, auth_headers, oats, missing):
    when = {"eaten_on": DAY, "meal": "lunch"}
    ghost = {"food_id": missing, "quantity": "1", "unit": "g"}
    responses = [
        client.get(f"{API}/foods/{missing}", headers=auth_headers),
        client.patch(f"{API}/foods/{missing}", json={"name": "X"}, headers=auth_headers),
        client.delete(f"{API}/foods/{missing}", headers=auth_headers),
        client.put(f"{API}/foods/{missing}/saved", headers=auth_headers),
        client.post(f"{API}/log", json=ghost | when, headers=auth_headers),
        client.patch(f"{API}/log/{missing}", json={"quantity": "1"}, headers=auth_headers),
        client.delete(f"{API}/log/{missing}", headers=auth_headers),
        client.get(f"{API}/recipes/{missing}", headers=auth_headers),
        client.put(f"{API}/recipes/{missing}", json=recipe_body(portion(oats, 1)), headers=auth_headers),
        client.delete(f"{API}/recipes/{missing}", headers=auth_headers),
        client.post(f"{API}/recipes", json=recipe_body(portion(oats, 1), ghost), headers=auth_headers),
        client.get(f"{API}/saved-meals/{missing}", headers=auth_headers),
        client.put(f"{API}/saved-meals/{missing}", json=meal_body(portion(oats, 1)), headers=auth_headers),
        client.delete(f"{API}/saved-meals/{missing}", headers=auth_headers),
        client.post(f"{API}/saved-meals/{missing}/log", json=when, headers=auth_headers),
        client.post(f"{API}/saved-meals", json=meal_body(portion(oats, 1), ghost), headers=auth_headers),
    ]
    assert [r.status_code for r in responses] == [404] * len(responses)
    assert client.delete(f"{API}/foods/{missing}/saved", headers=auth_headers).status_code == 204


def test_text_and_numbers_that_cannot_be_stored_are_422(client, auth_headers, oats):
    nul = "Soup\x00"
    recipe = make_recipe(client, auth_headers, portion(oats, 100))
    meal = make_meal(client, auth_headers, portion(oats, 100))
    responses = [
        client.post(f"{API}/recipes", json=recipe_body(portion(oats, 1), name=nul), headers=auth_headers),
        client.post(f"{API}/recipes", json=recipe_body(portion(oats, 1), notes=nul), headers=auth_headers),
        client.put(f"{API}/recipes/{recipe['id']}", json=recipe_body(portion(oats, 1), name=nul), headers=auth_headers),
        client.post(f"{API}/saved-meals", json=meal_body(portion(oats, 1), name=nul), headers=auth_headers),
        client.put(f"{API}/saved-meals/{meal['id']}", json=meal_body(portion(oats, 1), name=nul), headers=auth_headers),
        client.post(
            f"{API}/saved-meals/from-log", json={"name": nul, "eaten_on": DAY, "meal": "lunch"}, headers=auth_headers
        ),
        client.post(f"{API}/foods", json={"name": nul, "per_100": {"energy_kcal": "1"}}, headers=auth_headers),
        client.post(
            f"{API}/foods", json={"name": "X", "brand": nul, "per_100": {"energy_kcal": "1"}}, headers=auth_headers
        ),
        client.patch(f"{API}/foods/{oats['id']}", json={"serving_label": nul}, headers=auth_headers),
    ]
    # JSON may also carry text and numbers that cannot even be repeated in the error.
    as_json = auth_headers | {"content-type": "application/json"}
    item = b'{"food_id": %d, "quantity": %s, "unit": "g"}'
    for name, quantity in ((b"a\\ud800b", b"1"), (b"Soup", b"1e999"), (b"Soup", b"NaN")):
        portions = item % (oats["id"], quantity)
        recipe_json = b'{"name": "%s", "servings": 1, "ingredients": [%s]}' % (name, portions)
        meal_json = b'{"name": "%s", "items": [%s]}' % (name, portions)
        responses += [
            client.post(f"{API}/recipes", content=recipe_json, headers=as_json),
            client.post(f"{API}/saved-meals", content=meal_json, headers=as_json),
        ]
    assert [r.status_code for r in responses] == [422] * len(responses)
    assert all(r.json()["detail"] for r in responses)
    assert fetch(client, auth_headers, f"/recipes/{recipe['id']}") == recipe
    assert len(fetch(client, auth_headers, "/recipes")) == len(fetch(client, auth_headers, "/saved-meals")) == 1
    # A search for it finds nothing, in every scope.
    for scope in ("all", "saved", "custom", "recipes"):
        assert fetch(client, auth_headers, "/foods", scope=scope, q="Oa\x00ts") == []


def wait_until_blocked(first: Session, other: Future) -> None:
    """Wait until the other session's statement waits for a lock `first` holds, or the other session is done."""
    deadline = time.monotonic() + 10
    while not other.done() and not first.scalar(WAITING_ON_THIS_SESSION):
        assert time.monotonic() < deadline, "the second session never reached its write"
        time.sleep(0.01)


def app_session(engine) -> Session:
    """A session set up as the application's own (see app/database.py)."""
    return Session(engine, autoflush=False, expire_on_commit=False)


def committed_food(engine, user_id: int, name: str) -> int:
    with app_session(engine) as session:
        data = FoodCreate(name=name, per_100={"energy_kcal": "100"})
        return nutrition_service.create_food(session, session.get(User, user_id), data).id


def test_two_stars_at_once_leave_one_star(engine, committed_user_id):  # noqa: F811
    """The second star is written while the first one's row is inserted but not yet committed."""
    food_id = committed_food(engine, committed_user_id, "Oats")

    def star_in_another_session() -> None:
        with app_session(engine) as second:
            nutrition_service.save_food(second, second.get(User, committed_user_id), food_id)

    with ThreadPoolExecutor(max_workers=1) as pool, app_session(engine) as first:
        first.add(SavedFood(user_id=committed_user_id, food_id=food_id))
        first.flush()
        second_star = pool.submit(star_in_another_session)
        wait_until_blocked(first, second_star)
        first.commit()
        second_star.result(timeout=10)
        stars = select(func.count()).select_from(SavedFood).where(SavedFood.user_id == committed_user_id)
        assert first.scalar(stars) == 1


def test_a_star_on_a_food_archived_a_moment_later_does_no_harm(client, auth_headers, oats, monkeypatch):
    """The food is archived between the check that it can be starred and the star being written."""
    find = nutrition_service.repo.get_visible_food

    def find_then_archive(db, user_id, food_id):
        food = find(db, user_id, food_id)
        food.archived_at = utcnow()
        db.flush()
        return food

    with monkeypatch.context() as patch:
        patch.setattr(nutrition_service.repo, "get_visible_food", find_then_archive)
        assert client.put(f"{API}/foods/{oats['id']}/saved", headers=auth_headers).status_code == 200
    # The star exists but shows nowhere, and can be removed.
    assert fetch(client, auth_headers, "/foods", scope="saved") == []
    assert client.get(f"{API}/foods/{oats['id']}", headers=auth_headers).status_code == 404
    assert client.put(f"{API}/foods/{oats['id']}/saved", headers=auth_headers).status_code == 404
    assert client.delete(f"{API}/foods/{oats['id']}/saved", headers=auth_headers).status_code == 204


def test_a_star_on_a_food_that_is_deleted_a_moment_later_is_404(client, auth_headers, oats, monkeypatch):
    """The food's row goes (with its owner's account) after the check: the star has nothing to point at."""
    ghost = Food(id=987654, name="Ghost")
    with monkeypatch.context() as patch:
        patch.setattr(nutrition_service.repo, "get_visible_food", lambda *args: ghost)
        assert client.put(f"{API}/foods/987654/saved", headers=auth_headers).status_code == 404
    # The failed write was rolled back and the session still works.
    assert star(client, auth_headers, oats)["is_saved"] is True


def test_two_saves_of_a_recipe_at_once_run_one_after_the_other(engine, committed_user_id):  # noqa: F811
    """The second save starts while the first has written everything but not yet committed.

    Without the row lock it would read the recipe as it was before the first save and add its
    ingredients next to the first save's.
    """
    oats, rice = (committed_food(engine, committed_user_id, name) for name in ("Oats", "Rice"))

    def write(name: str, servings: int, *ingredients: tuple[int, int]) -> RecipeWrite:
        portions = [{"food_id": food_id, "quantity": grams, "unit": "g"} for food_id, grams in ingredients]
        return RecipeWrite(name=name, servings=servings, ingredients=portions)

    with app_session(engine) as setup:
        user = setup.get(User, committed_user_id)
        recipe_id = library_service.create_recipe(setup, user, write("Bowl", 1, (oats, 100))).recipe.id

    def save_in_another_session() -> None:
        with app_session(engine) as second:
            user = second.get(User, committed_user_id)
            library_service.update_recipe(second, user, recipe_id, write("Second", 4, (rice, 200), (oats, 20)))

    with ThreadPoolExecutor(max_workers=1) as pool, app_session(engine) as first:
        commit = first.commit
        first.commit = first.flush  # hold the first save open just before its commit
        user = first.get(User, committed_user_id)
        library_service.update_recipe(first, user, recipe_id, write("First", 2, (oats, 50), (rice, 50), (oats, 10)))
        second_save = pool.submit(save_in_another_session)
        wait_until_blocked(first, second_save)
        commit()
        second_save.result(timeout=10)

    with app_session(engine) as check:
        recipe = check.get(Recipe, recipe_id)
        assert [(i.position, i.food_id, i.amount) for i in recipe.ingredients] == [(0, rice, 200), (1, oats, 20)]
        assert (recipe.food.name, recipe.servings, recipe.food.serving_size) == ("Second", 4, 55)


def test_two_saves_of_a_saved_meal_at_once_run_one_after_the_other(engine, committed_user_id):  # noqa: F811
    oats, rice = (committed_food(engine, committed_user_id, name) for name in ("Oats", "Rice"))

    def write(name: str, *items: tuple[int, int]) -> SavedMealWrite:
        return SavedMealWrite(name=name, items=[{"food_id": f, "quantity": grams, "unit": "g"} for f, grams in items])

    with app_session(engine) as setup:
        user = setup.get(User, committed_user_id)
        meal_id = library_service.create_saved_meal(setup, user, write("Meal", (oats, 100))).meal.id

    def save_in_another_session() -> None:
        with app_session(engine) as second:
            user = second.get(User, committed_user_id)
            library_service.update_saved_meal(second, user, meal_id, write("Second", (rice, 200), (oats, 20)))

    with ThreadPoolExecutor(max_workers=1) as pool, app_session(engine) as first:
        commit = first.commit
        first.commit = first.flush
        user = first.get(User, committed_user_id)
        library_service.update_saved_meal(first, user, meal_id, write("First", (oats, 50), (rice, 50), (oats, 10)))
        second_save = pool.submit(save_in_another_session)
        wait_until_blocked(first, second_save)
        commit()
        second_save.result(timeout=10)

    with app_session(engine) as check:
        meal = check.get(SavedMeal, meal_id)
        assert meal.name == "Second"
        assert [(i.position, i.food_id, i.quantity) for i in meal.items] == [(0, rice, 200), (1, oats, 20)]


def test_a_food_that_goes_while_it_is_being_saved_is_a_conflict(client, auth_headers, oats, milk, monkeypatch):
    """The food's row goes (with an account) between the check that it can be used and the write."""
    recipe = make_recipe(client, auth_headers, portion(oats, 100))
    meal = make_meal(client, auth_headers, portion(oats, 100))
    find = library_service.food_repo.visible_foods

    def find_then_delete(db, user_id, food_ids):
        foods = find(db, user_id, food_ids)
        db.execute(Food.__table__.delete().where(Food.__table__.c.id == milk["id"]))
        return foods

    with_milk = [portion(oats, 50), portion(milk, 100, "ml")]
    with monkeypatch.context() as patch:
        patch.setattr(library_service.food_repo, "visible_foods", find_then_delete)
        responses = [
            client.post(f"{API}/recipes", json=recipe_body(*with_milk), headers=auth_headers),
            client.put(f"{API}/recipes/{recipe['id']}", json=recipe_body(*with_milk), headers=auth_headers),
            client.post(f"{API}/saved-meals", json=meal_body(*with_milk), headers=auth_headers),
            client.put(f"{API}/saved-meals/{meal['id']}", json=meal_body(*with_milk), headers=auth_headers),
        ]
    assert [r.status_code for r in responses] == [409] * 4
    assert all("Try again" in r.json()["detail"] for r in responses)
    # Each refused save was rolled back as a whole, and the session still works.
    assert fetch(client, auth_headers, "/recipes") == [recipe]
    assert fetch(client, auth_headers, "/saved-meals") == [meal]
    assert fetch(client, auth_headers, f"/foods/{milk['id']}") == milk


# --- Account deletion and the AI coach ---


def test_deleting_a_user_removes_their_library(client, auth_headers, oats, nutella, db):
    base = make_recipe(client, auth_headers, portion(oats, 100), portion(nutella, 15), name="Base")
    outer = make_recipe(client, auth_headers, portion(base["food"], 1, "serving"), portion(oats, 10), name="Outer")
    for food in (nutella, oats, base["food"], outer["food"]):
        star(client, auth_headers, food)
    meal = make_meal(
        client, auth_headers, portion(nutella, 15), portion(oats, 1, "serving"), portion(outer["food"], 50)
    )
    logged(client, auth_headers, base["food"]["id"], 1, unit="serving")
    assert len(log_meal(client, auth_headers, meal).json()["entries"]) == 3
    # An archived recipe and an archived food that are still pointed at.
    old = make_recipe(client, auth_headers, portion(oats, 100), name="Old")
    make_meal(client, auth_headers, portion(old["food"], 10), name="With old")
    assert client.delete(f"{API}/recipes/{old['id']}", headers=auth_headers).status_code == 204

    other = headers_for(client, "other@example.com")
    star(client, other, nutella)
    their_recipe = make_recipe(client, other, portion(nutella, 30), name="Theirs")
    their_meal = make_meal(client, other, portion(nutella, 30), portion(their_recipe["food"], 1, "serving"))
    their_entry = logged(client, other, their_recipe["food"]["id"], 1, unit="serving")

    user = user_named(db, "lifter@example.com")
    user_id = user.id
    db.delete(user)
    db.commit()
    db.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))  # run any deferred checks now
    db.expunge_all()

    def count(model, *where) -> int:
        return db.scalar(select(func.count()).select_from(model).where(*where))

    assert count(Food, Food.owner_user_id == user_id) == 0
    assert count(FoodLogEntry, FoodLogEntry.user_id == user_id) == 0
    assert count(SavedFood, SavedFood.user_id == user_id) == 0
    assert count(Recipe, Recipe.user_id == user_id) == 0
    assert count(SavedMeal, SavedMeal.user_id == user_id) == 0
    # Only the other user's rows are left.
    assert count(SavedFood) == 1 and count(Recipe) == 1 and count(SavedMeal) == 1
    assert count(RecipeIngredient) == 1 and count(SavedMealItem) == 2
    assert db.get(Food, nutella["id"]) is not None  # the shared cache stays
    assert fetch(client, other, "/recipes") == [their_recipe]
    assert fetch(client, other, "/saved-meals") == [their_meal]
    assert fetch(client, other, "/log", date=DAY)["entries"] == [their_entry]
    assert names(fetch(client, other, "/foods", scope="saved")) == ["Nutella"]


def test_coach_reads_entries_logged_from_recipes_and_saved_meals(client, auth_headers, oats, milk, db):
    recipe = make_recipe(client, auth_headers, portion(oats, 100), portion(milk, 100, "ml"), servings="1")
    assert recipe["food"]["per_100"] == nutrients(
        energy_kcal=222.0, protein_g=8.2, carbs_g=32.4, fat_g=5.3, sugar_g=2.4
    )
    logged(client, auth_headers, recipe["food"]["id"], 1, unit="serving")  # 200 g: 444 kcal
    meal = make_meal(client, auth_headers, portion(recipe["food"], 100), portion(oats, 50))  # 222 + 190 kcal
    assert log_meal(client, auth_headers, meal, slot="dinner").status_code == 201

    context = build_nutrition_context(db, user_named(db, "lifter@example.com"), date.fromisoformat(DAY))
    assert context.today_totals.entries == 3
    # 444 + 222 + 190 kcal; protein 16.4 + 8.2 + 6.5; carbs 64.8 + 32.4 + 30; fat 10.6 + 5.3 + 3.5.
    assert context.today_totals.totals.render() == "856 kcal, protein 31 g, carbs 127 g, fat 19 g"
    assert context.top_foods == ["Porridge", "Oats"]
    assert 'Most-logged foods in the last 14 days: "Porridge", "Oats"' in context.render()
