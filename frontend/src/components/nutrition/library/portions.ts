import type { Food, Nutrients, NutritionBasis, PortionIn, PortionItem, PortionUnit, SavedMeal } from '../../../types/nutrition'
import { NUTRIENT_KEYS, emptyNutrients, fmt1, fmtKcal, formatPortion, portionAmount, round, scaleNutrients } from '../portion'

// Shared by the recipe and saved-meal screens: the list of foods and portions while it is being
// edited, and the same totals maths as the API (docs/nutrition-api.md), so previews match what gets saved.

/** A recipe lists ingredients, a saved meal lists items. A few rules differ between the two. */
export type PortionListKind = 'recipe' | 'meal'

/** The id of the list on screen (the section PortionListEditor renders), for moving the focus to it. */
export const portionListId = (kind: PortionListKind) => `portion-list-${kind}`

/** The API takes up to 50 ingredients or items. */
export const MAX_PORTIONS = 50

/** One row of a recipe's ingredients or a saved meal's items while it is being edited. */
export interface PortionDraft {
  /** Identity of the row, stable while the list is edited. */
  key: number
  /** The food as it is now; null when it no longer exists. */
  food: Food | null
  name: string
  brand: string | null
  quantity: number
  unit: PortionUnit
  /** The food was deleted after it was added. The API still accepts it on a list that already has it. */
  archived: boolean
}

let lastKey = 0

export const draftFromFood = (food: Food, quantity: number, unit: PortionUnit): PortionDraft => ({
  key: ++lastKey,
  food,
  name: food.name,
  brand: food.brand,
  quantity,
  unit,
  archived: false,
})

export const draftFromItem = (item: PortionItem, archived: boolean): PortionDraft => ({
  key: ++lastKey,
  food: item.food,
  // Saving works every row out again from the food as it is now, so that is what the row shows.
  name: item.food?.name ?? item.food_name,
  brand: item.food ? item.food.brand : item.brand,
  quantity: item.quantity,
  unit: item.unit,
  archived,
})

/** A row without its key, as it is kept in an editor's unsaved draft (editorDraft.ts). */
export type PortionRow = Omit<PortionDraft, 'key'>

export const draftRows = (drafts: PortionDraft[]): PortionRow[] =>
  drafts.map(({ food, name, brand, quantity, unit, archived }) => ({ food, name, brand, quantity, unit, archived }))

/** Rows that were kept, as rows of the list again. Their keys are new: keys only last as long as the page. */
export const draftsFromRows = (rows: PortionRow[]): PortionDraft[] => rows.map((row) => ({ ...row, key: ++lastKey }))

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Whether something read back from storage is a list of rows that the editor can show. */
export function isPortionRows(value: unknown): value is PortionRow[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PORTIONS &&
    value.every(
      (row: unknown) =>
        isObject(row) &&
        typeof row.name === 'string' &&
        (row.brand === null || typeof row.brand === 'string') &&
        typeof row.quantity === 'number' &&
        (row.unit === 'g' || row.unit === 'ml' || row.unit === 'serving') &&
        typeof row.archived === 'boolean' &&
        (row.food === null ||
          (isObject(row.food) &&
            typeof row.food.id === 'number' &&
            typeof row.food.name === 'string' &&
            (row.food.basis === 'g' || row.food.basis === 'ml') &&
            isObject(row.food.per_100))),
    )
  )
}

export type PortionProblem = 'gone' | 'no-calories' | 'unit' | 'archived'

interface Portion {
  food: Food | null
  quantity: number
  unit: PortionUnit
}

/** What is wrong with a portion as its food is now, or null. `archived`: the food is known to be deleted. */
export function portionProblem(portion: Portion, archived: boolean): PortionProblem | null {
  if (!portion.food) return 'gone'
  if (portion.food.per_100.energy_kcal == null) return 'no-calories'
  if (portionAmount(portion.food, portion.quantity, portion.unit) == null) return 'unit'
  return archived ? 'archived' : null
}

/** Why a saved-meal item cannot be logged. The API only says that it cannot, so the reason is read from its food. */
export const itemProblem = (item: PortionItem): PortionProblem | null => (item.available ? null : portionProblem(item, true))

/** The foods of a saved meal's items that cannot be logged for a reason their food shows (no calories,
 * a unit that no longer fits). Such a food can have been deleted as well, which the item does not say. */
export const foodsToCheck = (items: PortionItem[]): number[] => [
  ...new Set(items.flatMap((item) => (!item.available && item.food && itemProblem(item) !== 'archived' ? [item.food.id] : []))),
]

export function problemText(problem: PortionProblem, portion: Portion): string {
  switch (problem) {
    case 'gone':
      return 'This food no longer exists.'
    case 'no-calories':
      return 'This food has no calories.'
    case 'unit':
      return portion.unit === 'serving' || !portion.food
        ? 'This food no longer has a serving size.'
        : `This food is now measured in ${portion.food.basis}, not ${portion.unit}.`
    case 'archived':
      return portion.food?.recipe_id != null ? 'This recipe was deleted.' : 'This food was deleted.'
  }
}

/** What is wrong with a row. A saved meal keeps a deleted food whatever its portion and skips it when
 * the meal is logged, so there a deleted food is only that: nothing about its portion is left to fix.
 * A recipe works a deleted ingredient out again when it is saved, so there the portion has to fit. */
export function draftProblem(draft: PortionDraft, kind: PortionListKind): PortionProblem | null {
  if (kind === 'meal' && draft.archived && draft.food) return 'archived'
  return portionProblem(draft, draft.archived)
}

/** A deleted food may stay on the list it is already on; anything else that is wrong has to be fixed first. */
export function blocksSave(draft: PortionDraft, kind: PortionListKind): boolean {
  const problem = draftProblem(draft, kind)
  return problem != null && problem !== 'archived'
}

/** Whether the row is part of the totals: a recipe keeps a deleted food's values, a saved meal leaves the food out. */
export function draftCounts(draft: PortionDraft, kind: PortionListKind): boolean {
  const problem = draftProblem(draft, kind)
  return problem == null || (kind === 'recipe' && problem === 'archived')
}

/** The portion in the food's basis unit; null when the food or the unit cannot be used. */
export function draftAmount(draft: PortionDraft): number | null {
  if (!draft.food || draft.food.per_100.energy_kcal == null) return null
  return portionAmount(draft.food, draft.quantity, draft.unit)
}

/** The row's totals from its food's per-100 values, as the API works them out; null when it cannot be used. */
export function draftNutrients(draft: PortionDraft): Nutrients | null {
  const amount = draftAmount(draft)
  return amount == null || !draft.food ? null : scaleNutrients(draft.food.per_100, amount)
}

/** The rows as the API takes them. Rows whose food no longer exists have nothing to send. */
export const toPortionsIn = (drafts: PortionDraft[]): PortionIn[] =>
  drafts.flatMap(({ food, quantity, unit }) => (food ? [{ food_id: food.id, quantity, unit }] : []))

// Totals are 2-decimal numbers and the API rounds halves up. Adding and dividing them as floats can
// land just below a half (4.35 / 2 would round to 2.17, the API stores 2.18), so this works in whole hundredths.
const hundredths = (value: number) => Math.round(value * 100)
const divideHalfUp = (a: number, b: number) => (a - (a % b)) / b + (a % b >= b / 2 ? 1 : 0)

/** Sum of totals: a nutrient none of them has stays null, otherwise a missing value counts as 0. */
export function sumNutrients(list: Nutrients[]): Nutrients {
  const totals = emptyNutrients()
  for (const key of NUTRIENT_KEYS) {
    const values = list.map((nutrients) => nutrients[key]).filter((value) => value != null)
    totals[key] = values.length ? values.reduce((sum, value) => sum + hundredths(value), 0) / 100 : null
  }
  return totals
}

/** Each total divided by `parts`, rounded half up to 2 decimals (a recipe's values per serving). */
export function divideNutrients(totals: Nutrients, parts: number): Nutrients {
  const result = emptyNutrients()
  for (const key of NUTRIENT_KEYS) {
    const value = totals[key]
    result[key] = value == null ? null : divideHalfUp(hundredths(value) * 100, hundredths(parts)) / 100
  }
  return result
}

/** Totals of the rows that count for this kind of list. */
export function draftTotals(drafts: PortionDraft[], kind: PortionListKind): Nutrients {
  return sumNutrients(drafts.flatMap((draft) => (draftCounts(draft, kind) ? (draftNutrients(draft) ?? []) : [])))
}

export interface RecipePreview {
  /** The whole recipe. */
  totals: Nutrients
  /** Null until the number of servings is known. */
  perServing: Nutrients | null
  /** Grams: the cooked weight when given, else the ingredient amounts added up (1 ml counts as 1 g). */
  totalWeight: number | null
  /** Grams in one serving. */
  servingSize: number | null
}

/** What saving would give: totals, values per serving and the weight of a serving. */
export function recipePreview(drafts: PortionDraft[], servings: number | null, cookedWeight: number | null): RecipePreview {
  const amounts = drafts.flatMap((draft) => (draftCounts(draft, 'recipe') ? (draftAmount(draft) ?? []) : []))
  const added = amounts.reduce((sum, amount) => sum + hundredths(amount), 0) / 100
  const totals = draftTotals(drafts, 'recipe')
  const totalWeight = cookedWeight ?? (amounts.length ? added : null)
  return {
    totals,
    perServing: servings == null ? null : divideNutrients(totals, servings),
    totalWeight,
    servingSize:
      totalWeight == null || servings == null ? null : divideHalfUp(hundredths(totalWeight) * 100, hundredths(servings)) / 100,
  }
}

/** A number typed by the user, rounded to 2 decimals; null unless it is above 0 and at most `max`. */
export function parsePositive(text: string, max: number): number | null {
  const trimmed = text.trim().replace(',', '.')
  const value = Number(trimmed)
  if (!trimmed || !Number.isFinite(value)) return null
  const rounded = round(value)
  return rounded > 0 && rounded <= max ? rounded : null
}

/** "1.5 servings (67.5 g)", "250 ml"; without the amount when it cannot be worked out. */
export function portionText(portion: { quantity: number; unit: PortionUnit; amount: number | null; basis: NutritionBasis }): string {
  if (portion.amount != null) return formatPortion({ ...portion, amount: portion.amount })
  if (portion.unit !== 'serving') return `${fmt1(portion.quantity)} ${portion.unit}`
  return `${fmt1(portion.quantity)} ${portion.quantity === 1 ? 'serving' : 'servings'}`
}

/** "P 10 · C 60 · F 18", as on the diary. */
export const macroLine = (nutrients: Nutrients) =>
  `P ${fmt1(nutrients.protein_g)} · C ${fmt1(nutrients.carbs_g)} · F ${fmt1(nutrients.fat_g)}`

/** "3 items", "1 item", "3 items, 1 unavailable". */
export function itemCountText(items: PortionItem[]): string {
  const unavailable = items.filter((item) => !item.available).length
  const count = `${items.length} ${items.length === 1 ? 'item' : 'items'}`
  return unavailable ? `${count}, ${unavailable} unavailable` : count
}

/** "2 items · 542 kcal": a saved meal in one line of a list. Without calories when none of its items can be logged. */
export function mealSummary(savedMeal: SavedMeal): string {
  const count = itemCountText(savedMeal.items)
  return savedMeal.totals.energy_kcal == null ? count : `${count} · ${fmtKcal(savedMeal.totals.energy_kcal)} kcal`
}
