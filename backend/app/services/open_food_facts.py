"""Open Food Facts product lookups by barcode.

Uses the v3 read-product API: GET /api/v3/product/{barcode}?fields=...
A found product answers 200 with {"status": "success", "product": {...}}; an unknown or
invalid code answers 404 with {"status": "failure", "result": {"id": "product_not_found"}}.
Open Food Facts normalises 12-digit UPC-A codes to 13 digits with a leading 0.
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx2

from app.config import get_settings
from app.models.enums import NutritionBasis
from app.utils.errors import ServiceUnavailableError

FIELDS = (
    "code,product_name,product_name_en,generic_name,brands,nutriments,serving_quantity,serving_quantity_unit,"
    "serving_size,image_front_small_url,image_url,product_quantity,product_quantity_unit,quantity"
)
UNAVAILABLE = "Food lookup is unavailable right now. Try again in a minute, or add the food yourself."
KJ_PER_KCAL = Decimal("4.184")
SALT_PER_SODIUM = Decimal("2.5")
# Upper bounds that a real product label cannot exceed (per 100 g or ml); anything above is bad data.
_LIMITS = {"energy_kcal": Decimal(900), "sodium_mg": Decimal(100000)}
_GRAM_LIMIT = Decimal(100)
_LIQUID_QUANTITY = re.compile(r"\d\s*(ml|cl|dl|l|fl\.?\s*oz)\b", re.IGNORECASE)
_WEIGHT_QUANTITY = re.compile(r"\d\s*(g|kg|mg)\b", re.IGNORECASE)

# Open Food Facts nutriment key (per 100 g/ml) -> our column, grams unless noted.
_NUTRIMENTS = {
    "protein_g": "proteins_100g",
    "carbs_g": "carbohydrates_100g",
    "fat_g": "fat_100g",
    "fiber_g": "fiber_100g",
    "sugar_g": "sugars_100g",
    "saturated_fat_g": "saturated-fat_100g",
}


@dataclass
class OffProduct:
    """A product mapped to Food column values (nutrients per 100 g or ml)."""

    barcode: str
    name: str
    brand: str | None
    basis: NutritionBasis
    serving_size: Decimal | None
    serving_label: str | None
    image_url: str | None
    nutrients: dict[str, Decimal | None] = field(default_factory=dict)


def _decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool) or value == "":
        return None
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except InvalidOperation:
        return None
    return number if number.is_finite() and number >= 0 else None


def _q(value: Decimal | None) -> Decimal | None:
    return None if value is None else value.quantize(Decimal("0.01"))


def _text(value: Any, max_length: int) -> str | None:
    if not isinstance(value, str):
        return None
    value = " ".join(value.split())
    return value[:max_length] or None


def _energy_kcal(n: dict[str, Any]) -> Decimal | None:
    kcal = _decimal(n.get("energy-kcal_100g"))
    if kcal is not None:
        return kcal
    kj = _decimal(n.get("energy-kj_100g"))
    if kj is None and str(n.get("energy_unit", "kJ")).lower() == "kj":
        kj = _decimal(n.get("energy_100g"))  # energy_100g is in kJ
    return None if kj is None else kj / KJ_PER_KCAL


def _sodium_mg(n: dict[str, Any]) -> Decimal | None:
    sodium_g = _decimal(n.get("sodium_100g"))
    if sodium_g is None:
        salt_g = _decimal(n.get("salt_100g"))
        sodium_g = None if salt_g is None else salt_g / SALT_PER_SODIUM
    return None if sodium_g is None else sodium_g * 1000


def _basis(product: dict[str, Any]) -> NutritionBasis:
    unit = str(product.get("product_quantity_unit") or "").strip().lower()
    if unit:
        return NutritionBasis.MILLILITRE if unit in {"ml", "cl", "dl", "l"} else NutritionBasis.GRAM
    quantity = product.get("quantity")
    if isinstance(quantity, str) and _LIQUID_QUANTITY.search(quantity):
        return NutritionBasis.MILLILITRE
    return NutritionBasis.GRAM


def _serving_fits(product: dict[str, Any], basis: NutritionBasis) -> bool:
    """Whether `serving_quantity` is in the basis unit, so a serving can be logged as g or ml.

    A powder sold by weight can give its serving as "250 ml (prepared)": counted as 250 g of
    powder it would be many scoops. `serving_quantity_unit` says g or ml; a record without it
    only has the unit in its `serving_size` text. When neither says, the serving is kept.
    """
    unit = str(product.get("serving_quantity_unit") or "").strip().lower()
    if unit:
        return unit == basis.value
    label = product.get("serving_size")
    if not isinstance(label, str):
        return True
    liquid = bool(_LIQUID_QUANTITY.search(label))
    weight = bool(_WEIGHT_QUANTITY.search(label))
    if liquid == weight:  # the text names neither kind of unit, or both
        return True
    return liquid == (basis == NutritionBasis.MILLILITRE)


def map_product(product: dict[str, Any], barcode: str) -> OffProduct:
    """Turn an Open Food Facts product object into Food values. Missing nutrients stay None."""
    n = product.get("nutriments") if isinstance(product.get("nutriments"), dict) else {}
    nutrients: dict[str, Decimal | None] = {"energy_kcal": _energy_kcal(n)}
    for column, key in _NUTRIMENTS.items():
        nutrients[column] = _decimal(n.get(key))
    nutrients["sodium_mg"] = _sodium_mg(n)
    for column, value in nutrients.items():
        limit = _LIMITS.get(column, _GRAM_LIMIT)
        nutrients[column] = _q(value) if value is not None and value <= limit else None

    name = next(
        (t for key in ("product_name", "product_name_en", "generic_name") if (t := _text(product.get(key), 300))),
        None,
    )
    brands = product.get("brands")
    brand = _text(brands.split(",")[0], 200) if isinstance(brands, str) else None
    basis = _basis(product)
    serving_size = _decimal(product.get("serving_quantity"))
    if serving_size is not None and not (0 < serving_size < Decimal(1000000)):
        serving_size = None
    serving_label = _text(product.get("serving_size"), 100)
    if not _serving_fits(product, basis):
        serving_size = serving_label = None
    image = _text(product.get("image_front_small_url"), 1000) or _text(product.get("image_url"), 1000)
    return OffProduct(
        barcode=barcode,
        name=name or f"Product {barcode}",
        brand=brand,
        basis=basis,
        serving_size=_q(serving_size),
        serving_label=serving_label,
        image_url=image,
        nutrients=nutrients,
    )


class OpenFoodFactsClient:
    def __init__(self, http: httpx2.Client) -> None:
        self.http = http

    def fetch_product(self, barcode: str) -> OffProduct | None:
        """Return the product, or None when Open Food Facts has no product for the code.

        Raises ServiceUnavailableError on network errors, timeouts, rate limits and server errors.
        """
        try:
            response = self.http.get(f"/api/v3/product/{barcode}", params={"fields": FIELDS})
        except httpx2.HTTPError as exc:
            raise ServiceUnavailableError(UNAVAILABLE) from exc
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise ServiceUnavailableError(UNAVAILABLE)
        try:
            body = response.json()
        except ValueError as exc:
            raise ServiceUnavailableError(UNAVAILABLE) from exc
        product = body.get("product") if isinstance(body, dict) else None
        if not isinstance(product, dict):
            return None
        return map_product(product, barcode)


def make_http_client(transport: httpx2.BaseTransport | None = None) -> httpx2.Client:
    settings = get_settings()
    return httpx2.Client(
        base_url=settings.off_base_url,
        headers={"User-Agent": settings.off_user_agent, "Accept": "application/json"},
        timeout=httpx2.Timeout(settings.off_timeout_seconds),
        transport=transport,
    )


def get_off_client() -> Iterator[OpenFoodFactsClient]:
    """FastAPI dependency. Tests override it with a client on an httpx2.MockTransport."""
    http = make_http_client()
    try:
        yield OpenFoodFactsClient(http)
    finally:
        http.close()
