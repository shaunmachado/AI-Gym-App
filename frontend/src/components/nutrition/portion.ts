import type { MealType, NutrientKey, Nutrients, NutritionBasis, PortionUnit } from '../../types/nutrition'
import { isoDate, todayIso } from '../../utils/dates'

// Same portion maths as the API (docs/nutrition-api.md), so previews match what gets saved.

export const MEALS: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
]

export const mealLabel = (meal: MealType) => MEALS.find((m) => m.value === meal)?.label ?? meal

export const NUTRIENT_KEYS: NutrientKey[] = [
  'energy_kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sugar_g',
  'saturated_fat_g',
  'sodium_mg',
]

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  energy_kcal: 'Calories',
  protein_g: 'Protein',
  carbs_g: 'Carbs',
  fat_g: 'Fat',
  fiber_g: 'Fiber',
  sugar_g: 'Sugar',
  saturated_fat_g: 'Saturated fat',
  sodium_mg: 'Sodium',
}

export const nutrientUnit = (key: NutrientKey) => (key === 'energy_kcal' ? 'kcal' : key === 'sodium_mg' ? 'mg' : 'g')

export const emptyNutrients = (): Nutrients => ({
  energy_kcal: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  fiber_g: null,
  sugar_g: null,
  saturated_fat_g: null,
  sodium_mg: null,
})

export const round = (value: number, places = 2) => {
  const factor = 10 ** places
  return Math.round((value + Number.EPSILON) * factor) / factor
}

/** "12.5", "12" (1 decimal, no trailing .0). */
export const fmt1 = (value: number | null | undefined) => (value == null ? '–' : String(round(value, 1)))

export const fmtKcal = (value: number | null | undefined) => (value == null ? '–' : Math.round(value).toLocaleString())

export interface PortionFood {
  basis: NutritionBasis
  serving_size: number | null
}

/** Units the food can be logged in: servings first when it has a serving size, then its basis unit. */
export function unitsFor(food: PortionFood): PortionUnit[] {
  return food.serving_size ? ['serving', food.basis] : [food.basis]
}

// The API multiplies exact 2-decimal numbers and rounds halves up. Floats hold some exact halves just
// below the half (8.29 * 50 / 100 = 4.145 would round to 4.14, the API stores 4.15), so amounts and
// totals are worked out in whole hundredths.
const hundredths = (value: number) => Math.round(value * 100)
const divideHalfUp = (a: number, b: number) => (a - (a % b)) / b + (a % b >= b / 2 ? 1 : 0)

/** The portion in the food's basis unit (g or ml); null when the unit cannot be used. */
export function portionAmount(food: PortionFood, quantity: number, unit: PortionUnit): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null
  if (unit === 'serving') {
    return food.serving_size ? divideHalfUp(hundredths(quantity) * hundredths(food.serving_size), 100) / 100 : null
  }
  return unit === food.basis ? quantity : null
}

/** Totals for `amount` g/ml from per-100 values: per_100 * amount / 100, rounded half up to 2 decimals. Missing stays null. */
export function scaleNutrients(per100: Nutrients, amount: number): Nutrients {
  const result = emptyNutrients()
  for (const key of NUTRIENT_KEYS) {
    const value = per100[key]
    result[key] = value == null ? null : divideHalfUp(hundredths(value) * hundredths(amount), 10000) / 100
  }
  return result
}

export function defaultPortion(food: PortionFood): { quantity: number; unit: PortionUnit } {
  return food.serving_size ? { quantity: 1, unit: 'serving' } : { quantity: 100, unit: food.basis }
}

export function quickPicks(unit: PortionUnit): number[] {
  if (unit === 'serving') return [0.5, 1, 1.5, 2]
  if (unit === 'ml') return [100, 250, 330, 500]
  return [50, 100, 150, 200]
}

/** Keep the same amount when switching unit (e.g. 1 serving of 40 g -> 40 g). */
export function convertQuantity(food: PortionFood, quantity: number, from: PortionUnit, to: PortionUnit): number {
  const amount = portionAmount(food, quantity, from)
  if (amount == null) return to === 'serving' ? 1 : 100
  if (to === 'serving') return food.serving_size ? round(amount / food.serving_size) : quantity
  return round(amount)
}

/** "1.5 servings (60 g)", "1 serving (40 g)", "250 ml". */
export function formatPortion(entry: { quantity: number; unit: PortionUnit; amount: number; basis: NutritionBasis }) {
  if (entry.unit !== 'serving') return `${fmt1(entry.quantity)} ${entry.unit}`
  const word = entry.quantity === 1 ? 'serving' : 'servings'
  return `${fmt1(entry.quantity)} ${word} (${fmt1(entry.amount)} ${entry.basis})`
}

export function unitLabel(unit: PortionUnit, servingLabel?: string | null) {
  if (unit === 'serving') return servingLabel ? `Servings (${servingLabel})` : 'Servings'
  return unit
}

/** Names of the core nutrients a food is missing (what makes it incomplete). */
export function missingCore(per100: Nutrients): string[] {
  return (['energy_kcal', 'protein_g', 'carbs_g', 'fat_g'] as const)
    .filter((key) => per100[key] == null)
    .map((key) => NUTRIENT_LABELS[key].toLowerCase())
}

/** The largest quantity the API takes for a portion, whatever its unit. */
export const MAX_QUANTITY = 10000

/** Parse a quantity typed by the user; null unless 0 < q <= 10000. */
export function parseQuantity(text: string): number | null {
  const value = Number(text.replace(',', '.'))
  if (!text.trim() || !Number.isFinite(value) || value <= 0 || value > MAX_QUANTITY) return null
  return round(value)
}

// Dates are local calendar days as YYYY-MM-DD.
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDate(new Date(y, m - 1, d + days))
}

/** A real calendar day in the range the API accepts (2000-01-01 to 2100-12-31). */
export function isIsoDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  // An impossible day such as 2026-02-31 rolls over into the next month, so it does not format back to itself.
  return isoDate(new Date(y, m - 1, d)) === value && value >= '2000-01-01' && value <= '2100-12-31'
}

export function dayLabel(iso: string, today = todayIso()): string {
  if (iso === today) return 'Today'
  if (iso === addDays(today, -1)) return 'Yesterday'
  if (iso === addDays(today, 1)) return 'Tomorrow'
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: y === new Date().getFullYear() ? undefined : 'numeric',
  })
}

/** A sensible meal for the time of day. */
export function mealForHour(hour: number): MealType {
  if (hour < 11) return 'breakfast'
  if (hour < 15) return 'lunch'
  if (hour >= 17 && hour < 22) return 'dinner'
  return 'snack'
}

export const isMeal = (value: string | null): value is MealType => MEALS.some((m) => m.value === value)
