# Nutrition API contract

All paths are under `/api/v1/nutrition` and need a logged-in user. Request and response
shapes are the Pydantic models in `backend/app/schemas/nutrition.py`.

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/foods/barcode/{barcode}` | barcode: 6 to 14 digits | `FoodRead`. 404 `{"detail": ...}` when no product exists for the code. 503 when Open Food Facts is unreachable or rate-limiting. 422 for a malformed code. The user's own custom food with that barcode wins over the shared Open Food Facts product. |
| GET | `/foods` | `q` (optional, name or brand), `limit` (1-100, default 20), `scope` (default `all`, see the food library below) | `list[FoodRead]`: the user's custom foods and recipes and cached Open Food Facts foods. Without `q`: the user's recently logged foods, most recent first. |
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

## Food library: saved foods, recipes and saved meals

Shapes are in `backend/app/schemas/nutrition_library.py`; models in
`backend/app/models/nutrition_library.py`. All paths are under `/api/v1/nutrition`.

### Changes to foods

- `FoodRead` gains `is_saved` (the user starred it) and `recipe_id` (set when the food is one of
  the user's recipes, `source` `recipe`). `is_custom` stays true only for hand-entered foods.
  The food of an archived recipe, which is only ever returned inside an ingredient or a
  saved-meal item, keeps its `recipe_id`.
- `FoodRead` gains `archived`: true when the food was deleted (its row has `archived_at` set),
  false otherwise. It is always present. Archived foods are never returned by search, barcode
  lookup or `GET /foods/{id}`, so there it is always false. It can be true only where a food is
  returned as it is now, archived or not: inside a recipe ingredient or a saved-meal item
  (`PortionRead.food`). A deleted hand-entered food and the food of an archived recipe both
  have it true there.
- `GET /foods` gains `scope`: `all` (default, unchanged: search over the user's foods, recipes
  and cached Open Food Facts foods; without `q`, recently logged foods), `saved`, `custom`,
  `recipes`. With a scope other than `all`, an empty `q` lists everything in the scope by name,
  and `q` filters inside the scope (on name or brand, still by name). `limit` may go up to 100.
  Archived foods are never listed, starred or not.
- `PATCH` and `DELETE /foods/{id}` still work only on hand-entered foods. A recipe's food is
  changed through the recipe (404 here).

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/foods/{id}` | | `FoodRead` for any food the user can log (404 otherwise). |
| PUT | `/foods/{id}/saved` | | `FoodRead` with `is_saved` true. Idempotent. Any food the user can log (404 otherwise). |
| DELETE | `/foods/{id}/saved` | | 204. Idempotent, also for a food that is archived or unknown. |
| GET | `/recipes` | | `list[RecipeRead]`, by name. Archived recipes are left out. |
| POST | `/recipes` | `RecipeWrite` | 201 `RecipeRead` |
| GET | `/recipes/{id}` | | `RecipeRead` (404 for another user's or an archived recipe) |
| PUT | `/recipes/{id}` | `RecipeWrite` | `RecipeRead`. Replaces everything, including the ingredient list. |
| DELETE | `/recipes/{id}` | | 204. Archives the recipe's food, which hides the recipe; past log entries keep their snapshot. |
| GET | `/saved-meals` | | `list[SavedMealRead]`, by name |
| POST | `/saved-meals` | `SavedMealWrite` | 201 `SavedMealRead` |
| POST | `/saved-meals/from-log` | `SavedMealFromLog` | 201 `SavedMealRead` built from the entries in that meal slot on that day, in logged order. Entries that could not be logged again as entered (food archived or gone, unit no longer fits) are left out; 422 when nothing is left. |
| GET | `/saved-meals/{id}` | | `SavedMealRead` |
| PUT | `/saved-meals/{id}` | `SavedMealWrite` | `SavedMealRead`. Replaces the name and the item list. |
| DELETE | `/saved-meals/{id}` | | 204 (log entries made from it are kept) |
| POST | `/saved-meals/{id}/log` | `LogSavedMeal` | 201 `LogSavedMealResult`: one log entry per item, in order. |

"A food the user can log" means a shared Open Food Facts food or one of the user's own foods
or recipes, not archived. "By name" means by name without regard to case, then by id.

### Recipes

A recipe is stored as a `Food` with `source` `recipe`, owned by the user, so it shows up in
food search, can be starred, and is logged with the normal `POST /log` (by serving or grams).
An archived recipe is one whose food is archived.

- Each ingredient is a food the user can log, with calories, and a portion that follows the
  portion rules above (unit matches the basis, or servings with a serving size). Errors are the
  same as for logging (404 unknown food, 422 otherwise). A recipe cannot contain itself (422);
  other recipes are allowed as ingredients. On `PUT`, a food that has since been archived is
  still accepted if the recipe already has it as an ingredient; its snapshot is rebuilt from
  the values it was archived with. Its portion has to fit those values like any other: servings
  of a food that was archived without a serving size are a 422. The ingredient's stored
  `amount`, sent in the food's basis unit, is the same portion and is accepted, as long as the
  food still has the snapshot's basis and the amount is at most 10000, the largest `quantity`.
- Each ingredient stores a snapshot: the food's name, brand, basis and serving size, the amount,
  and the nutrient totals for that amount (worked out as for a log entry). The recipe does not
  change when an ingredient's food is edited later; saving the recipe again rebuilds all
  snapshots from the foods' current values.
- `totals` = sum of the ingredient totals. A nutrient no ingredient has is null; otherwise
  missing values count as 0.
- `total_weight` = `cooked_weight` when given, else the sum of the ingredient amounts (1 ml is
  counted as 1 g).
- The recipe's food: `name` as the recipe, `basis` g, `serving_size = total_weight / servings`,
  `serving_label` "1 serving", `per_100 = totals * 100 / total_weight`; all rounded half up to
  2 decimals.
- 422 when the rounded serving would be under 0.01 g or over 10000 g, or when a rounded per-100
  value would be outside what a hand-entered food allows (900 kcal, 100 g of protein, carbs,
  fat, fiber, sugar or saturated fat, 100000 mg of sodium): the cooked weight is too low for
  these ingredients. A refused `PUT` leaves the recipe as it was.
- `per_serving = totals / servings` (2 decimals). Logging a serving does not use it: the entry is
  worked out like any other (see Portion maths), from the food's per-100 values and serving
  size, and both of those are rounded. So one logged serving can differ from `per_serving`, and
  logged servings need not add up to `totals`. For a nutrient the difference is at most about
  `0.01 + 0.00005 * (serving_size + the nutrient's per-100 value)`, so it grows with the weight
  of a serving. In kcal that is up to 0.02 for a 200 g serving of a dish with 150 kcal per 100 g,
  up to 0.06 for a 1000 g serving of a dish with 50 kcal per 100 g, and up to 0.51 for a 10000 g
  serving, the largest there is, of a dish with 5 kcal per 100 g.
- `PortionRead` on an ingredient: the snapshot values, plus `food` (the food as it is now,
  archived or not) and `available` (the food still exists and is not archived). When the food
  was deleted, `food.archived` is true and `available` is false; the snapshot values stay.

### Saved meals

A saved meal is a list of foods and portions. Items are references, not snapshots:

- Reading a saved meal works each item out from the food's current values: `food_name`,
  `brand`, `basis` and `serving_size` are the food's too. An item whose food was archived, has
  no calories, or no longer fits its unit (basis changed, serving size removed) has `available`
  false, null `amount` and null nutrients, and is left out of `totals`.
- `PortionRead` on an item: `food` is the food as it is now, archived or not. When the food was
  deleted, `food.archived` is true and `available` is false. `food.archived` does not depend on
  why else the item is unavailable: an item in servings whose food lost its serving size has it
  false, and true once that food is deleted.
- `totals` adds the available items up as a recipe's totals do: a nutrient none of them has is
  null (all of them when no item is available); otherwise missing values count as 0.
- `POST`/`PUT` validate every item like a log entry (404 unknown food, 422 otherwise). On `PUT`,
  an item whose food was archived is still accepted if the meal already has that food, with
  any portion; it stays unavailable.
- `POST /saved-meals/from-log` is also a 422 when the slot is empty and when more than 50
  entries are left, because a saved meal holds up to 50 items.
- `POST /saved-meals/{id}/log` creates a normal log entry for each available item, in one
  transaction, on the given day and meal slot: the same entry `POST /log` makes for that food
  and portion. Unavailable items are skipped and listed in `skipped` with the food's name and
  the reason in words. 422 when no item can be logged. Reading a saved meal and logging it use
  the same check, so an item is logged exactly when it is `available`.

Users only ever see and change their own recipes, saved meals and stars (404 otherwise).
Deleting a user removes all of it.

### Input the API refuses

Under `/api/v1/nutrition`, an id too large for the database (over 2147483647) or below 1 is an
unknown id: 404, or 204 when removing a star. Text with a NUL character is a 422. A JSON body
whose text is not valid Unicode (a lone surrogate) or that has a number that is not finite
(`NaN`, `1e999`) is a 422 on every path of the API; its `detail` is then one sentence instead
of the usual list of errors, because that input cannot be repeated in the answer.
