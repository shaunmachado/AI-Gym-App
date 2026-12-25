// Shared builders for nutrition tests, so every test file makes foods, entries, recipes and
// saved meals with the same complete shapes. Pass overrides for what the test is about.
import type { Food, LogEntry, Nutrients, PortionItem, Recipe, SavedMeal } from '../types/nutrition'

export const makeNutrients = (values: Partial<Nutrients> = {}): Nutrients => ({
  energy_kcal: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  fiber_g: null,
  sugar_g: null,
  saturated_fat_g: null,
  sodium_mg: null,
  ...values,
})

export const makeFood = (overrides: Partial<Food> = {}): Food => ({
  id: 7,
  source: 'open_food_facts',
  barcode: '5000112637922',
  name: 'Granola',
  brand: 'Crunchy Co',
  basis: 'g',
  serving_size: 45,
  serving_label: '1 bowl',
  image_url: null,
  per_100: makeNutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
  is_custom: false,
  complete: true,
  is_saved: false,
  recipe_id: null,
  archived: false,
  ...overrides,
})

/** A hand-entered food of the user's. */
export const makeCustomFood = (overrides: Partial<Food> = {}): Food =>
  makeFood({ id: 12, source: 'custom', is_custom: true, barcode: null, name: 'Home-made hummus', brand: null, ...overrides })

export const makeEntry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 1,
  food_id: 7,
  eaten_on: '2026-12-20',
  meal: 'breakfast',
  food_name: 'Granola',
  brand: 'Crunchy Co',
  basis: 'g',
  serving_size: 45,
  quantity: 1,
  unit: 'serving',
  amount: 45,
  nutrients: makeNutrients({ energy_kcal: 202.5, protein_g: 4.5, carbs_g: 27, fat_g: 8.1, sugar_g: 9 }),
  per_100: makeNutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
  ...overrides,
})

/** A recipe ingredient or saved-meal item: 100 g of Granola unless overridden. */
export const makePortionItem = (overrides: Partial<PortionItem> = {}): PortionItem => {
  const food = overrides.food === undefined ? makeFood() : overrides.food
  return {
    id: 1,
    food_id: food?.id ?? null,
    food,
    food_name: food?.name ?? 'Granola',
    brand: food?.brand ?? null,
    basis: food?.basis ?? 'g',
    serving_size: food?.serving_size ?? null,
    quantity: 100,
    unit: 'g',
    amount: 100,
    nutrients: makeNutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
    available: true,
    ...overrides,
  }
}

export const makeRecipe = (overrides: Partial<Recipe> = {}): Recipe => ({
  id: 3,
  name: 'Overnight oats',
  servings: 2,
  cooked_weight: null,
  total_weight: 100,
  notes: null,
  ingredients: [makePortionItem()],
  totals: makeNutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
  per_serving: makeNutrients({ energy_kcal: 225, protein_g: 5, carbs_g: 30, fat_g: 9, sugar_g: 10 }),
  food: makeFood({
    id: 30,
    source: 'recipe',
    barcode: null,
    name: 'Overnight oats',
    brand: null,
    serving_size: 50,
    serving_label: '1 serving',
    recipe_id: 3,
  }),
  updated_at: '2026-12-20T10:00:00Z',
  ...overrides,
})

export const makeSavedMeal = (overrides: Partial<SavedMeal> = {}): SavedMeal => ({
  id: 4,
  name: 'Usual breakfast',
  items: [makePortionItem()],
  totals: makeNutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
  updated_at: '2026-12-20T10:00:00Z',
  ...overrides,
})
