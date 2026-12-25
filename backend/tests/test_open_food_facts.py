"""Open Food Facts client: mapping products to foods, and HTTP error handling.

The fixtures are trimmed copies of real v3 read-product responses (December 2026).
No test touches the network: the HTTP client runs on an httpx2.MockTransport.
"""

import copy
from decimal import Decimal

import httpx2
import pytest

from app.models.enums import NutritionBasis
from app.services.open_food_facts import FIELDS, OpenFoodFactsClient, make_http_client, map_product
from app.utils.errors import ServiceUnavailableError

NUTELLA = {
    "code": "3017624010701",
    "errors": [],
    "product": {
        "brands": "Ferrero",
        "code": "3017624010701",
        "generic_name": "",
        "image_front_small_url": "https://images.openfoodfacts.org/images/products/301/762/401/0701/front_en.100.200.jpg",
        "image_url": "https://images.openfoodfacts.org/images/products/301/762/401/0701/front_en.100.400.jpg",
        "nutriments": {
            "carbohydrates_100g": 57.5,
            "energy": 2228,
            "energy-kcal": 539,
            "energy-kcal_100g": 539,
            "energy-kcal_unit": "kcal",
            "energy-kj_100g": 2228,
            "energy_100g": 2228,
            "energy_unit": "kJ",
            "fat_100g": 30.9,
            "proteins_100g": 6.3,
            "salt_100g": 0.1075,
            "saturated-fat_100g": 10.6,
            "sodium_100g": 0.043,
            "sugars_100g": 56.3,
        },
        "product_name": "Nutella",
        "product_name_en": "Nutella",
        "product_quantity": 400,
        "product_quantity_unit": "g",
        "quantity": "400.0 g",
    },
    "result": {"id": "product_found", "lc_name": "Product found", "name": "Product found"},
    "status": "success",
    "warnings": [],
}

COCA_COLA = {
    "code": "5449000000996",
    "errors": [],
    "product": {
        "brands": "COCA-COLA SERVICES SA/NV",
        "code": "5449000000996",
        "generic_name": "Bebida refrescante aromatizada",
        "image_front_small_url": "https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.200.jpg",
        "image_url": "https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.400.jpg",
        "nutriments": {
            "carbohydrates_100g": 10.9,
            "energy-kcal_100g": 44,
            "energy-kj_100g": 185,
            "energy_100g": 185,
            "energy_unit": "kJ",
            "fat_100g": 0,
            "proteins_100g": 0,
            "salt_100g": 0,
            "saturated-fat_100g": 0,
            "sodium_100g": 0,
            "sugars_100g": 10.9,
        },
        "nutrition_data_prepared_per": "100g",
        "product_name": "Coca-Cola Original",
        "product_name_en": "Coca-Cola Original",
        "product_quantity": 330,
        "product_quantity_unit": "ml",
        "quantity": "330 ml",
        "serving_quantity": 330,
        "serving_quantity_unit": "ml",
        "serving_size": "1 portion (330 ml)",
    },
    "result": {"id": "product_found", "lc_name": "Product found", "name": "Product found"},
    "status": "success",
    "warnings": [],
}

# Asked for as the 12-digit UPC-A 737628064502; Open Food Facts answers with the 13-digit code.
NOODLES = {
    "code": "0737628064502",
    "errors": [],
    "product": {
        "brands": "Simply Asia, Thai Kitchen",
        "code": "0737628064502",
        "generic_name": "Rice Noodles",
        "image_front_small_url": "https://images.openfoodfacts.org/images/products/073/762/806/4502/front_en.6.200.jpg",
        "image_url": "https://images.openfoodfacts.org/images/products/073/762/806/4502/front_en.6.400.jpg",
        "nutriments": {
            "carbohydrates_100g": 71.15,
            "energy-kcal_100g": 385,
            "energy-kj_100g": 1672.82,
            "energy_100g": 1672.82,
            "energy_unit": "kJ",
            "fat_100g": 7.69,
            "fiber_100g": 1.9,
            "proteins_100g": 9.62,
            "salt_100g": 0.72,
            "saturated-fat_100g": 1.92,
            "sodium_100g": 0.288,
            "sugars_100g": 13.46,
        },
        "product_name": "Thai peanut noodle kit includes stir-fry rice noodles & thai peanut seasoning",
        "product_quantity": 155,
        "product_quantity_unit": "g",
        "quantity": "155 g",
        "serving_quantity": 52,
        "serving_size": "0.333 PACKAGE (52 g)",
    },
    "result": {"id": "product_found", "lc_name": "Product found", "name": "Product found"},
    "status": "success_with_warnings",
    "warnings": [
        {
            "field": {"id": "code", "value": "0737628064502"},
            "impact": {"id": "none", "lc_name": "None", "name": "None"},
            "message": {"id": "different_normalized_product_code", "lc_name": "", "name": ""},
        }
    ],
}

# The real answer for 0000000000000: HTTP 404.
NOT_FOUND = {
    "code": "00000000",
    "errors": [
        {
            "field": {"id": "code", "value": "00000000"},
            "impact": {"id": "failure", "lc_name": "Failure", "name": "Failure"},
            "message": {"id": "product_not_found", "lc_name": "", "name": ""},
        }
    ],
    "result": {"id": "product_not_found", "lc_name": "Product not found", "name": "Product not found"},
    "status": "failure",
    "warnings": [],
}

PRODUCTS = {"3017624010701": NUTELLA, "5449000000996": COCA_COLA, "0737628064502": NOODLES}


def product(fixture: dict, **changes) -> dict:
    data = copy.deepcopy(fixture["product"])
    data.update(changes)
    return data


def client_for(handler) -> OpenFoodFactsClient:
    return OpenFoodFactsClient(make_http_client(httpx2.MockTransport(handler)))


# --- Mapping ---


def test_maps_a_solid_product():
    food = map_product(product(NUTELLA), "3017624010701")
    assert food.barcode == "3017624010701"
    assert food.name == "Nutella"
    assert food.brand == "Ferrero"
    assert food.basis == NutritionBasis.GRAM
    assert food.serving_size is None and food.serving_label is None
    assert food.image_url.endswith("front_en.100.200.jpg")  # the small front image
    assert food.nutrients == {
        "energy_kcal": Decimal("539.00"),
        "protein_g": Decimal("6.30"),
        "carbs_g": Decimal("57.50"),
        "fat_g": Decimal("30.90"),
        "fiber_g": None,  # not on the label
        "sugar_g": Decimal("56.30"),
        "saturated_fat_g": Decimal("10.60"),
        "sodium_mg": Decimal("43.00"),  # 0.043 g
    }


def test_maps_a_drink_per_100_ml_with_its_serving():
    food = map_product(product(COCA_COLA), "5449000000996")
    assert food.basis == NutritionBasis.MILLILITRE
    assert food.serving_size == Decimal("330.00")
    assert food.serving_label == "1 portion (330 ml)"
    assert food.brand == "COCA-COLA SERVICES SA/NV"
    assert food.nutrients["energy_kcal"] == Decimal("44.00")
    assert food.nutrients["fat_g"] == Decimal("0.00")  # a real zero, not missing
    assert food.nutrients["sodium_mg"] == Decimal("0.00")


def test_first_brand_and_serving_from_the_label():
    food = map_product(product(NOODLES), "0737628064502")
    assert food.brand == "Simply Asia"
    assert food.serving_size == Decimal("52.00")
    assert food.serving_label == "0.333 PACKAGE (52 g)"
    assert food.nutrients["fiber_g"] == Decimal("1.90")
    assert food.nutrients["sodium_mg"] == Decimal("288.00")


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"product_quantity_unit": None, "quantity": "1.5 L"}, NutritionBasis.MILLILITRE),
        ({"product_quantity_unit": None, "quantity": "33 cl"}, NutritionBasis.MILLILITRE),
        ({"product_quantity_unit": None, "quantity": "12 fl oz"}, NutritionBasis.MILLILITRE),
        ({"product_quantity_unit": None, "quantity": "400 g"}, NutritionBasis.GRAM),
        ({"product_quantity_unit": None, "quantity": None}, NutritionBasis.GRAM),
        ({"product_quantity_unit": "ML"}, NutritionBasis.MILLILITRE),
        ({"product_quantity_unit": "g", "quantity": "1 l"}, NutritionBasis.GRAM),  # the unit field wins
    ],
)
def test_basis_from_quantity(changes, expected):
    assert map_product(product(NUTELLA, **changes), "1").basis == expected


def test_kilojoules_only():
    nutriments = {"energy-kj_100g": 2228, "proteins_100g": 6.3}
    food = map_product(product(NUTELLA, nutriments=nutriments), "1")
    assert food.nutrients["energy_kcal"] == Decimal("532.50")  # 2228 / 4.184 = 532.5


def test_energy_100g_in_kilojoules_when_nothing_else():
    food = map_product(product(NUTELLA, nutriments={"energy_100g": 185, "energy_unit": "kJ"}), "1")
    assert food.nutrients["energy_kcal"] == Decimal("44.22")


def test_energy_100g_in_kcal_is_not_divided_again():
    food = map_product(product(NUTELLA, nutriments={"energy_100g": 44, "energy_unit": "kcal"}), "1")
    assert food.nutrients["energy_kcal"] is None


def test_sodium_from_salt():
    food = map_product(product(NUTELLA, nutriments={"energy-kcal_100g": 100, "salt_100g": 1.25}), "1")
    assert food.nutrients["sodium_mg"] == Decimal("500.00")  # 1.25 g salt / 2.5 = 0.5 g sodium


def test_missing_nutrients_stay_none():
    food = map_product(product(NUTELLA, nutriments={}), "1")
    assert set(food.nutrients.values()) == {None}
    food = map_product(product(NUTELLA, nutriments=None), "1")
    assert set(food.nutrients.values()) == {None}


def test_bad_values_are_dropped():
    nutriments = {"energy-kcal_100g": "n/a", "proteins_100g": -1, "fat_100g": 250, "sugars_100g": "12,5"}
    food = map_product(product(NUTELLA, nutriments=nutriments), "1")
    assert food.nutrients["energy_kcal"] is None
    assert food.nutrients["protein_g"] is None
    assert food.nutrients["fat_g"] is None  # over 100 g per 100 g
    assert food.nutrients["sugar_g"] == Decimal("12.50")


def test_name_falls_back():
    assert map_product(product(NUTELLA, product_name="", product_name_en="Hazelnut spread"), "1").name == (
        "Hazelnut spread"
    )
    no_names = product(COCA_COLA, product_name=None, product_name_en="  ")
    assert map_product(no_names, "1").name == "Bebida refrescante aromatizada"
    nameless = product(NUTELLA, product_name=None, product_name_en=None, generic_name=None)
    assert map_product(nameless, "3017624010701").name == "Product 3017624010701"


def test_serving_quantity_as_text_and_image_fallback():
    food = map_product(product(NOODLES, serving_quantity="52.5", image_front_small_url=None), "1")
    assert food.serving_size == Decimal("52.50")
    assert food.image_url.endswith("front_en.6.400.jpg")
    assert map_product(product(NOODLES, serving_quantity=0), "1").serving_size is None


POWDER = {"product_quantity": 500, "product_quantity_unit": "g", "quantity": "500 g", "serving_quantity": 250}
DRINK = {"serving_quantity": 30}  # on the Coca-Cola fixture, sold by the ml


@pytest.mark.parametrize(
    ("fixture", "changes", "kept"),
    [
        # A drink powder sold by weight whose serving is the prepared drink.
        (NUTELLA, POWDER | {"serving_quantity_unit": "ml", "serving_size": "250 ml (prepared)"}, False),
        (NUTELLA, POWDER | {"serving_quantity_unit": "g", "serving_size": "1 tub (250 g)"}, True),
        (NUTELLA, POWDER | {"serving_quantity_unit": "G", "serving_size": "250 ml"}, True),  # the unit field wins
        (COCA_COLA, DRINK | {"serving_quantity_unit": "g", "serving_size": "30 g"}, False),
        # No unit field: the serving_size text says which unit it is.
        (NUTELLA, POWDER | {"serving_size": "250 ml (prepared)"}, False),
        (NUTELLA, POWDER | {"serving_size": "1 glass (25 cl)"}, False),
        (NUTELLA, POWDER | {"serving_size": "1 bar (250 g)"}, True),
        (COCA_COLA, DRINK | {"serving_quantity_unit": None, "serving_size": "30 g"}, False),
        (COCA_COLA, DRINK | {"serving_quantity_unit": None, "serving_size": "1 shot (30 ml)"}, True),
        # Neither says, or the text names both: kept, as before.
        (NUTELLA, POWDER | {"serving_size": "1 tub"}, True),
        (NUTELLA, POWDER | {"serving_size": None}, True),
        (NUTELLA, POWDER | {"serving_size": "250 ml (25 g of powder)"}, True),
    ],
)
def test_serving_is_kept_only_when_it_is_in_the_basis_unit(fixture, changes, kept):
    food = map_product(product(fixture, **changes), "1")
    if kept:
        assert food.serving_size == Decimal(changes["serving_quantity"])
        assert food.serving_label == changes["serving_size"]
    else:
        assert food.serving_size is None and food.serving_label is None


def test_long_text_is_cut_to_the_column_size():
    food = map_product(product(NUTELLA, product_name="x" * 400, brands="y" * 300), "1")
    assert len(food.name) == 300 and len(food.brand) == 200


# --- HTTP ---


def test_fetch_uses_v3_with_fields_and_user_agent():
    seen = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json=NUTELLA)

    food = client_for(handler).fetch_product("3017624010701")
    assert food is not None and food.name == "Nutella"
    (request,) = seen
    assert request.url.host == "world.openfoodfacts.org"
    assert request.url.path == "/api/v3/product/3017624010701"
    assert request.url.params["fields"] == FIELDS
    assert request.headers["User-Agent"] == "AIGymApp/0.1 (self-hosted)"


def test_not_found_returns_none():
    assert client_for(lambda r: httpx2.Response(404, json=NOT_FOUND)).fetch_product("0000000000000") is None


def test_ok_without_product_returns_none():
    body = {"status": "failure", "result": {"id": "product_not_found"}}
    assert client_for(lambda r: httpx2.Response(200, json=body)).fetch_product("123456") is None


@pytest.mark.parametrize("status_code", [429, 500, 502, 503, 403])
def test_rate_limit_and_server_errors_raise(status_code):
    with pytest.raises(ServiceUnavailableError) as raised:
        client_for(lambda r: httpx2.Response(status_code, text="busy")).fetch_product("3017624010701")
    assert raised.value.status_code == 503
    assert "Try again" in raised.value.detail


@pytest.mark.parametrize("error", [httpx2.ConnectError, httpx2.ReadTimeout])
def test_network_errors_raise(error):
    def handler(request: httpx2.Request) -> httpx2.Response:
        raise error("down", request=request)

    with pytest.raises(ServiceUnavailableError):
        client_for(handler).fetch_product("3017624010701")


def test_invalid_json_raises():
    with pytest.raises(ServiceUnavailableError):
        client_for(lambda r: httpx2.Response(200, text="<html>maintenance</html>")).fetch_product("1234567")
