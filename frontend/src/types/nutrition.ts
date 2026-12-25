// Mirrors backend/app/schemas/nutrition.py. Nutrients on a food are per 100 g (or ml); elsewhere totals.
export type FoodSource = 'open_food_facts' | 'custom' | 'recipe'
/** Which foods a search lists: everything, the starred ones, hand-entered foods, or recipes. */
export type FoodScope = 'all' | 'saved' | 'custom' | 'recipes'
export type NutritionBasis = 'g' | 'ml'
export type PortionUnit = 'g' | 'ml' | 'serving'
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface Nutrients {
  energy_kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  fiber_g: number | null
  sugar_g: number | null
  saturated_fat_g: number | null
  sodium_mg: number | null
}

export type NutrientKey = keyof Nutrients

export interface Food {
  id: number
  source: FoodSource
  barcode: string | null
  name: string
  brand: string | null
  basis: NutritionBasis
  serving_size: number | null
  serving_label: string | null
  image_url: string | null
  per_100: Nutrients
  /** True only for a hand-entered food (editable). A recipe has `recipe_id` instead. */
  is_custom: boolean
  complete: boolean
  /** The user starred this food. */
  is_saved: boolean
  /** Set when the food is one of the user's recipes (source 'recipe'). */
  recipe_id: number | null
  /** The food was deleted. Search, barcode lookup and `GET /foods/{id}` never return such a food, so it is
   * only ever true on the food inside a recipe ingredient or a saved-meal item, and on a deleted recipe's food. */
  archived: boolean
}

/** Per-100 values entered by hand; calories are required. */
export type NutrientsIn = Partial<Nutrients> & { energy_kcal: number }

export interface FoodCreate {
  name: string
  brand?: string | null
  barcode?: string | null
  basis: NutritionBasis
  serving_size?: number | null
  serving_label?: string | null
  per_100: NutrientsIn
}

export type FoodUpdate = Partial<FoodCreate>

export interface LogEntryCreate {
  food_id: number
  eaten_on: string
  meal: MealType
  quantity: number
  unit: PortionUnit
}

export interface LogEntryUpdate {
  eaten_on?: string
  meal?: MealType
  quantity?: number
  unit?: PortionUnit
}

export interface LogEntry {
  id: number
  food_id: number | null
  eaten_on: string
  meal: MealType
  food_name: string
  brand: string | null
  basis: NutritionBasis
  serving_size: number | null
  quantity: number
  unit: PortionUnit
  amount: number
  /** Totals for this portion. */
  nutrients: Nutrients
  /** The food's per-100 values when it was logged; totals = per_100 * amount / 100. */
  per_100: Nutrients
}

export interface Targets {
  energy_kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
}

export interface MealTotals {
  meal: MealType
  nutrients: Nutrients
  entry_count: number
}

export interface DayLog {
  date: string
  entries: LogEntry[]
  meals: MealTotals[]
  totals: Nutrients
  targets: Targets
}

export interface DaySummary {
  date: string
  totals: Nutrients
  entry_count: number
}

export interface NutritionSummary {
  start: string
  end: string
  days: DaySummary[]
  logged_days: number
  averages: Nutrients
  targets: Targets
}

// --- Food library: saved foods, recipes and saved meals (backend/app/schemas/nutrition_library.py) ---

/** A food and how much of it: a recipe ingredient or a saved-meal item, as sent to the API. */
export interface PortionIn {
  food_id: number
  quantity: number
  unit: PortionUnit
}

/** A recipe ingredient or a saved-meal item, as the API returns it. */
export interface PortionItem {
  id: number
  food_id: number | null
  /** The food as it is now, deleted (`archived`) or not; null when it no longer exists. */
  food: Food | null
  food_name: string
  brand: string | null
  basis: NutritionBasis
  serving_size: number | null
  quantity: number
  unit: PortionUnit
  /** The portion in the basis unit; null when it cannot be worked out. */
  amount: number | null
  /** Totals for this portion; all null when it cannot be worked out. */
  nutrients: Nutrients
  /** Recipe ingredient: its food still exists and is not archived. Saved-meal item: it can be logged right now. */
  available: boolean
}

export interface Recipe {
  id: number
  name: string
  servings: number
  /** Weight of the finished dish in grams, as entered; null when the ingredient amounts are added up. */
  cooked_weight: number | null
  /** Grams the per-100 values are based on. */
  total_weight: number
  notes: string | null
  ingredients: PortionItem[]
  /** The whole recipe. */
  totals: Nutrients
  per_serving: Nutrients
  /** The recipe as a loggable food (log it by serving or by grams). */
  food: Food
  updated_at: string
}

export interface RecipeWrite {
  name: string
  servings: number
  cooked_weight?: number | null
  notes?: string | null
  ingredients: PortionIn[]
}

export interface SavedMeal {
  id: number
  name: string
  /** Worked out from each food's current values. */
  items: PortionItem[]
  /** Sum of the available items. */
  totals: Nutrients
  updated_at: string
}

export interface SavedMealWrite {
  name: string
  items: PortionIn[]
}

/** Save what was logged in one meal slot of a day as a reusable meal. */
export interface SavedMealFromLog {
  name: string
  eaten_on: string
  meal: MealType
}

export interface LogSavedMeal {
  eaten_on: string
  meal: MealType
}

export interface LogSavedMealResult {
  entries: LogEntry[]
  /** Items that could not be logged, with the reason. */
  skipped: { food_name: string; reason: string }[]
}
