import type { Food, Nutrients, NutritionBasis, PortionIn, PortionItem, PortionUnit, SavedMeal } from '../../../types/nutrition'
import {
  MAX_QUANTITY,
  NUTRIENT_KEYS,
  emptyNutrients,
  fmt1,
  fmtKcal,
  formatPortion,
  portionAmount,
  round,
  scaleNutrients,
} from '../portion'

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
  /** The food as it is now; null when it no longer exists. A food that was deleted after it was added says
   * so itself (`archived`). The API still accepts it on a list that already has it. */
  food: Food | null
  name: string
  brand: string | null
  quantity: number
  unit: PortionUnit
}

let lastKey = 0

export const draftFromFood = (food: Food, quantity: number, unit: PortionUnit): PortionDraft => ({
  key: ++lastKey,
  food,
  name: food.name,
  brand: food.brand,
  quantity,
  unit,
})

export const draftFromItem = (item: PortionItem): PortionDraft => ({
  key: ++lastKey,
  food: item.food,
  // Saving works every row out again from the food as it is now, so that is what the row shows.
  name: item.food?.name ?? item.food_name,
  brand: item.food ? item.food.brand : item.brand,
  quantity: item.quantity,
  unit: item.unit,
})

/** A recipe's ingredient as a row: the portion it was saved with, with one exception. A food can lose its
 * serving size and be deleted after that. Saving works a deleted ingredient out again from the food as it was
 * deleted, so the API would refuse "2 servings" of it, and no serving size can be given back to a deleted
 * food. What the recipe has stored for the ingredient is its amount in g or ml. While the food is still
 * measured in that unit, the API takes that amount, so the row is that amount: the ingredient stays in the
 * recipe and counts, with nothing for the user to put right. */
export function draftFromIngredient(item: PortionItem): PortionDraft {
  const draft = draftFromItem(item)
  const { food, amount } = item
  if (!food?.archived || portionAmount(food, item.quantity, item.unit) != null) return draft
  // Not when the amount is in another unit than the food has now, or more than the API takes as a quantity:
  // the row then asks for a new portion (`draftProblem`).
  const fits = amount != null && item.basis === food.basis && amount > 0 && amount <= MAX_QUANTITY
  return fits ? { ...draft, quantity: amount, unit: food.basis } : draft
}

/** A row without its key, as it is kept in an editor's unsaved draft (editorDraft.ts). */
export type PortionRow = Omit<PortionDraft, 'key'>

export const draftRows = (drafts: PortionDraft[]): PortionRow[] =>
  drafts.map(({ food, name, brand, quantity, unit }) => ({ food, name, brand, quantity, unit }))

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
        (row.food === null ||
          (isObject(row.food) &&
            typeof row.food.id === 'number' &&
            typeof row.food.name === 'string' &&
            (row.food.basis === 'g' || row.food.basis === 'ml') &&
            // Whether the food was deleted decides what the row may do, so a food that does not say is not taken.
            typeof row.food.archived === 'boolean' &&
            isObject(row.food.per_100))),
    )
  )
}

/** What can be wrong with a row. `gone`: its food no longer exists. `archived`: its food was deleted. */
export type PortionProblem = 'gone' | 'archived' | 'no-calories' | 'unit'

/** What can be wrong with a saved-meal item: the same, or `unavailable` when the API will not log it for
 * a reason its food does not show (the portion comes out too small or too large to store). */
export type ItemProblem = PortionProblem | 'unavailable'

interface Portion {
  food: Food | null
  quantity: number
  unit: PortionUnit
}

/** Why this much of a food cannot be worked out from the food as it is now, or null when it can. */
function fitProblem(food: Food, portion: Portion): 'no-calories' | 'unit' | null {
  if (food.per_100.energy_kcal == null) return 'no-calories'
  if (portionAmount(food, portion.quantity, portion.unit) == null) return 'unit'
  return null
}

/** Why a saved-meal item cannot be logged, or null when it can. The API only says that it cannot, so the
 * reason is read from its food. A food that was deleted is deleted whatever else is wrong with it: it can
 * have lost its serving size or its calories before it went, and nothing about it is left to fix. */
export function itemProblem(item: PortionItem): ItemProblem | null {
  if (item.available) return null
  if (!item.food) return 'gone'
  if (item.food.archived) return 'archived'
  return fitProblem(item.food, item) ?? 'unavailable'
}

export function problemText(problem: ItemProblem, portion: Portion): string {
  switch (problem) {
    case 'gone':
      return 'This food no longer exists.'
    case 'archived':
      return portion.food?.recipe_id != null ? 'This recipe was deleted.' : 'This food was deleted.'
    case 'no-calories':
      return 'This food has no calories.'
    case 'unit': {
      const { food, unit } = portion
      // Only a recipe's row comes here with a deleted food (`draftProblem`). It says so: nothing about such a
      // food can be put right, only the portion.
      if (unit === 'serving' || !food) {
        return food?.archived ? 'This food was deleted and no longer has a serving size.' : 'This food no longer has a serving size.'
      }
      return food.archived
        ? `This food was deleted and is measured in ${food.basis}, not ${unit}.`
        : `This food is now measured in ${food.basis}, not ${unit}.`
    }
    case 'unavailable':
      return 'This food cannot be logged right now.'
  }
}

/** What is wrong with a row, read from its food as it is now. A food that no longer exists is that and
 * nothing else. A saved meal keeps a deleted food whatever its portion and skips it when the meal is
 * logged, so there a deleted food is only that too: nothing about its portion is left to fix.
 * A recipe works a deleted ingredient out again when it is saved, from the values the food was deleted
 * with, so there the portion still has to fit. A recipe that is opened gives such an ingredient a portion
 * that fits wherever it can (`draftFromIngredient`). */
export function draftProblem(draft: PortionDraft, kind: PortionListKind): PortionProblem | null {
  if (!draft.food) return 'gone'
  if (draft.food.archived && kind === 'meal') return 'archived'
  return fitProblem(draft.food, draft) ?? (draft.food.archived ? 'archived' : null)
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
