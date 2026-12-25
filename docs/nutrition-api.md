# Nutrition API contract

All paths are under `/api/v1/nutrition` and need a logged-in user. Request and response
shapes are the Pydantic models in `backend/app/schemas/nutrition.py`.

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/foods/barcode/{barcode}` | barcode: 6 to 14 digits | `FoodRead`. 404 `{"detail": ...}` when no product exists for the code. 503 when Open Food Facts is unreachable or rate-limiting. 422 for a malformed code. The user's own custom food with that barcode wins over the shared Open Food Facts product. |
| GET | `/foods` | `q` (optional, name or brand), `limit` (1-50, default 20) | `list[FoodRead]`: the user's custom foods and cached Open Food Facts foods. Without `q`: the user's recently logged foods, most recent first. |
| POST | `/foods` | `FoodCreate` | 201 `FoodRead` (custom food). 409 if the user already has a custom food with that barcode. |
| PATCH | `/foods/{id}` | `FoodUpdate` | `FoodRead`. Only the user's own custom foods (404 otherwise). |
| DELETE | `/foods/{id}` | | 204. Archives the user's custom food: it leaves search and barcode lookup; past log entries keep their snapshot. |
| GET | `/log` | `date` (YYYY-MM-DD, required) | `DayLog` |
| POST | `/log` | `LogEntryCreate` | 201 `LogEntryRead` |
| PATCH | `/log/{id}` | `LogEntryUpdate` | `LogEntryRead` |
| DELETE | `/log/{id}` | | 204 |
| GET | `/summary` | `days` (1-90, default 7), `end` (date, default today) | `NutritionSummary` |
| GET | `/targets` | | `Targets` (all null until set) |
| PUT | `/targets` | `TargetsIn` | `Targets` |

## Portion maths

Nutrients on a food are per 100 of its `basis` unit (g, or ml for drinks).

- `unit` `g` or `ml` must equal the food's basis (422 otherwise); `amount = quantity`.
- `unit` `serving` needs the food's `serving_size` (422 otherwise); `amount = quantity * serving_size`.
- Each nutrient total `= per_100 * amount / 100`, rounded to 2 decimals. A nutrient the food lacks stays null on the entry.
- A food with no calories (`energy_kcal` null) cannot be logged (422 with a message asking for a custom food).
- Editing an entry's quantity or unit rescales its stored totals in proportion to the new amount, so it works even after the food is deleted or changed.

Daily totals add up the entries; a nutrient no entry has is 0. `meals` always lists breakfast, lunch, dinner and snack.

## Open Food Facts

Barcode lookups use the Open Food Facts product API. Products are cached in `foods`
(`owner_user_id` NULL, `source` `open_food_facts`) and refreshed when older than 30 days,
because the API allows about 15 product reads per minute per IP. Data from Open Food Facts
is under the Open Database License (ODbL); the app shows that attribution on those foods.
