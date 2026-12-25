# Nutrition API contract

All paths are under `/api/v1/nutrition` and need a logged-in user. Request and response
shapes are the Pydantic models in `backend/app/schemas/nutrition.py`.

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/foods/barcode/{barcode}` | barcode: 6 to 14 digits | `FoodRead`. 404 `{"detail": ...}` when no product exists for the code. 503 when Open Food Facts is unreachable or rate-limiting. 422 for a malformed code. The user's own custom food with that barcode wins over the shared Open Food Facts product. |
| GET | `/foods` | `q` (optional, name or brand), `limit` (1-50, default 20) | `list[FoodRead]`: the user's custom foods and cached Open Food Facts foods. Without `q`: the user's recently logged foods, most recent first. |
| POST | `/foods` | `FoodCreate` | 201 `FoodRead` (custom food). 409 if the user already has a custom food with that barcode. 422 for a name that is empty or only spaces. |
| PATCH | `/foods/{id}` | `FoodUpdate` | `FoodRead`. Only the user's own custom foods (404 otherwise). 409 and 422 as for POST. |
| DELETE | `/foods/{id}` | | 204. Archives the user's custom food: it leaves search and barcode lookup; past log entries keep their snapshot. |
| GET | `/log` | `date` (YYYY-MM-DD, required) | `DayLog` |
| POST | `/log` | `LogEntryCreate` | 201 `LogEntryRead` |
| PATCH | `/log/{id}` | `LogEntryUpdate` | `LogEntryRead` |
| DELETE | `/log/{id}` | | 204 |
| GET | `/summary` | `days` (1-90, default 7), `end` (date, default today in UTC) | `NutritionSummary` |
| GET | `/targets` | | `Targets` (all null until set) |
| PUT | `/targets` | `TargetsIn` | `Targets` |

Every date the API takes (`date` and `end` in the query, `eaten_on` in a body) must be from
2000-01-01 through 2100-12-31; anything else is a 422.

The server never uses its own local date. `eaten_on` is the calendar date on the user's device,
and the default `end` of `/summary` is today's date in UTC. The AI coach reads this food log:
`POST /api/v1/ai/knowledge/ask` takes an optional `today` (YYYY-MM-DD, the date on the user's
device) next to `question`. It is used when it is within one day of the UTC date; when it is
missing or further away, the UTC date is used.

In a custom food's `name`, `brand` and `serving_label`, runs of spaces, tabs and line breaks
are saved as one space, and the ends are trimmed.

## Portion maths

Nutrients on a food are per 100 of its `basis` unit (g, or ml for drinks).

- `unit` `g` or `ml` must equal the food's basis (422 otherwise); `amount = quantity`.
- `unit` `serving` needs the food's `serving_size` (422 otherwise); `amount = quantity * serving_size`, rounded half up to 2 decimals.
- Each nutrient total `= per_100 * amount / 100`, worked out from that rounded amount and then rounded half up to 2 decimals itself. A quarter of a 33.3 g serving at 539 kcal per 100 g is 8.33 g and 44.9 kcal, not 8.325 g and 44.87 kcal. A nutrient the food lacks stays null on the entry.
- An entry keeps the food's per-100 values from the moment it was logged. `LogEntryRead.per_100` returns them, next to the totals in `nutrients`.
- A food with no calories (`energy_kcal` null) cannot be logged (422 with a message asking for a custom food).
- Editing an entry's quantity or unit works out every total again as `per_100 * new amount / 100` from the entry's own `per_100`, rounded the same way. It uses the entry's own `basis` and `serving_size` too, never the food as it is now and never the old rounded totals, so rounding does not build up over edits and it works after the food is changed or archived.

Daily totals add up the entries; a nutrient no entry has is 0. `meals` always lists breakfast, lunch, dinner and snack.

## Open Food Facts

Barcode lookups use the Open Food Facts product API. Products are cached in `foods`
(`owner_user_id` NULL, `source` `open_food_facts`) and refreshed when older than 30 days,
because the API allows about 15 product reads per minute per IP. A product's serving is kept
only when it is in the food's basis unit (`serving_quantity_unit`, or the unit in the
`serving_size` text when that field is missing): a powder sold by weight with a serving of
"250 ml (prepared)" gets no `serving_size` or `serving_label`. Data from Open Food Facts
is under the Open Database License (ODbL); the app shows that attribution on those foods.
