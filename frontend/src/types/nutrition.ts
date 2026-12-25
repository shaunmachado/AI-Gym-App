// Mirrors backend/app/schemas/nutrition.py. Nutrients on a food are per 100 g (or ml); elsewhere totals.
export type FoodSource = 'open_food_facts' | 'custom'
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
  is_custom: boolean
  complete: boolean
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
