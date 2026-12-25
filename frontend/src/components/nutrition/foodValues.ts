import type { Food, FoodCreate, FoodUpdate, NutrientKey, NutritionBasis } from '../../types/nutrition'
import { NUTRIENT_KEYS, emptyNutrients, round } from './portion'

export interface FoodFormValues {
  name: string
  brand: string
  barcode: string
  basis: NutritionBasis
  serving_size: string
  serving_label: string
  per_100: Record<NutrientKey, string>
}

export type FoodFormErrors = Partial<Record<'name' | 'brand' | 'barcode' | 'serving_size' | 'serving_label' | NutrientKey | 'macros', string>>

const text = (value: number | null | undefined) => (value == null ? '' : String(round(value)))

/** Blank values, optionally prefilled from a (possibly incomplete) food and/or a barcode. */
export function initialFoodValues(from?: Partial<Food> | null, barcode?: string): FoodFormValues {
  const per_100 = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, text(from?.per_100?.[k])])) as Record<NutrientKey, string>
  return {
    name: from?.name ?? '',
    brand: from?.brand ?? '',
    barcode: barcode ?? from?.barcode ?? '',
    basis: from?.basis ?? 'g',
    serving_size: text(from?.serving_size),
    serving_label: from?.serving_label ?? '',
    per_100,
  }
}

const LIMITS: Record<NutrientKey, number> = {
  energy_kcal: 900,
  protein_g: 100,
  carbs_g: 100,
  fat_g: 100,
  fiber_g: 100,
  sugar_g: 100,
  saturated_fat_g: 100,
  sodium_mg: 100000,
}

function parseNumber(value: string): number | null | 'invalid' {
  const trimmed = value.trim().replace(',', '.')
  if (!trimmed) return null
  const number = Number(trimmed)
  return Number.isFinite(number) ? number : 'invalid'
}

/** Check the form and build the API body. */
export function validateFood(values: FoodFormValues): { errors: FoodFormErrors; body?: FoodCreate } {
  const errors: FoodFormErrors = {}
  const name = values.name.trim()
  if (!name) errors.name = 'Enter a name.'
  else if (name.length > 300) errors.name = 'Keep the name under 300 characters.'
  if (values.brand.trim().length > 200) errors.brand = 'Keep the brand under 200 characters.'
  const barcode = values.barcode.replace(/\s/g, '')
  if (barcode && !/^\d{6,14}$/.test(barcode)) errors.barcode = 'A barcode is 6 to 14 digits.'
  if (values.serving_label.trim().length > 100) errors.serving_label = 'Keep the label under 100 characters.'

  const serving = parseNumber(values.serving_size)
  if (serving === 'invalid' || (serving !== null && (serving <= 0 || serving > 10000)))
    errors.serving_size = `Enter a serving size between 0 and 10000 ${values.basis}.`

  const per100: Partial<Record<NutrientKey, number>> = {}
  for (const key of NUTRIENT_KEYS) {
    const value = parseNumber(values.per_100[key])
    if (value === null) {
      if (key === 'energy_kcal') errors.energy_kcal = 'Enter the calories per 100.'
      continue
    }
    if (value === 'invalid' || value < 0 || value > LIMITS[key]) {
      errors[key] = `Enter a number from 0 to ${LIMITS[key]}.`
      continue
    }
    per100[key] = round(value)
  }
  const macros = (per100.protein_g ?? 0) + (per100.carbs_g ?? 0) + (per100.fat_g ?? 0)
  if (values.basis === 'g' && macros > 100) errors.macros = 'Protein, carbs and fat add up to more than 100 g per 100 g.'
  if (per100.sugar_g != null && per100.carbs_g != null && per100.sugar_g > per100.carbs_g)
    errors.sugar_g = 'Sugar cannot be more than carbs.'
  if (per100.saturated_fat_g != null && per100.fat_g != null && per100.saturated_fat_g > per100.fat_g)
    errors.saturated_fat_g = 'Saturated fat cannot be more than fat.'

  if (Object.keys(errors).length) return { errors }
  return {
    errors,
    body: {
      name,
      brand: values.brand.trim() || null,
      barcode: barcode || null,
      basis: values.basis,
      serving_size: serving === null ? null : round(serving as number),
      serving_label: values.serving_label.trim() || null,
      per_100: { ...per100, energy_kcal: per100.energy_kcal as number },
    },
  }
}

/** The PATCH body for a food changed in the form. The API keeps whatever a PATCH leaves out, so
 * everything is sent: a cleared brand, barcode, serving size or serving name goes as null, and
 * `per_100` names every nutrient because it replaces the whole label. */
export function foodUpdate(body: FoodCreate): FoodUpdate {
  return { ...body, per_100: { ...emptyNutrients(), ...body.per_100 } }
}
