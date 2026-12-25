import { describe, expect, it } from 'vitest'
import type { Nutrients } from '../../types/nutrition'
import {
  addDays,
  convertQuantity,
  defaultPortion,
  emptyNutrients,
  fmt1,
  formatPortion,
  isIsoDate,
  mealForHour,
  missingCore,
  parseQuantity,
  portionAmount,
  scaleNutrients,
  unitsFor,
} from './portion'

const per100: Nutrients = { ...emptyNutrients(), energy_kcal: 389, protein_g: 16.9, carbs_g: 66.3, fat_g: 6.9, fiber_g: 10.6 }
const bar = { basis: 'g' as const, serving_size: 40 }
const loose = { basis: 'g' as const, serving_size: null }

describe('portion maths', () => {
  it('turns a quantity and unit into an amount in the basis unit', () => {
    expect(portionAmount(bar, 1.5, 'serving')).toBe(60)
    expect(portionAmount(bar, 30, 'g')).toBe(30)
    expect(portionAmount(bar, 30, 'ml')).toBeNull() // must match the basis
    expect(portionAmount(loose, 1, 'serving')).toBeNull() // no serving size
    expect(portionAmount(bar, 0, 'g')).toBeNull()
  })

  it('scales per-100 values to the amount, rounded to 2 decimals, keeping missing values null', () => {
    const totals = scaleNutrients(per100, 60)
    expect(totals.energy_kcal).toBe(233.4)
    expect(totals.protein_g).toBe(10.14)
    expect(totals.carbs_g).toBe(39.78)
    expect(totals.fiber_g).toBe(6.36)
    expect(totals.sugar_g).toBeNull()
    expect(fmt1(totals.protein_g)).toBe('10.1')
    expect(fmt1(null)).toBe('–')
  })

  it('rounds exact halves up like the API, where float maths would land just below them', () => {
    const protein = (per100g: number, amount: number) => scaleNutrients({ ...emptyNutrients(), protein_g: per100g }, amount).protein_g
    expect(protein(8.29, 50)).toBe(4.15) // 4.145
    expect(protein(0.29, 750)).toBe(2.18) // 2.175
    expect(protein(0.15, 1450)).toBe(2.18) // 2.175
    expect(protein(0.9, 3)).toBe(0.03) // 0.027, not a half
    expect(portionAmount({ basis: 'g', serving_size: 33.33 }, 1.5, 'serving')).toBe(50) // 49.995
    expect(portionAmount({ basis: 'g', serving_size: 33.33 }, 0.5, 'serving')).toBe(16.67) // 16.665
  })

  it('offers servings first and keeps the amount when switching unit', () => {
    expect(unitsFor(bar)).toEqual(['serving', 'g'])
    expect(unitsFor({ basis: 'ml', serving_size: null })).toEqual(['ml'])
    expect(defaultPortion(bar)).toEqual({ quantity: 1, unit: 'serving' })
    expect(defaultPortion(loose)).toEqual({ quantity: 100, unit: 'g' })
    expect(convertQuantity(bar, 1.5, 'serving', 'g')).toBe(60)
    expect(convertQuantity(bar, 50, 'g', 'serving')).toBe(1.25)
  })

  it('formats portions', () => {
    expect(formatPortion({ quantity: 1.5, unit: 'serving', amount: 60, basis: 'g' })).toBe('1.5 servings (60 g)')
    expect(formatPortion({ quantity: 1, unit: 'serving', amount: 40, basis: 'g' })).toBe('1 serving (40 g)')
    expect(formatPortion({ quantity: 250, unit: 'ml', amount: 250, basis: 'ml' })).toBe('250 ml')
  })

  it('parses quantities and lists missing core nutrients', () => {
    expect(parseQuantity('1,5')).toBe(1.5)
    expect(parseQuantity('0')).toBeNull()
    expect(parseQuantity('abc')).toBeNull()
    expect(parseQuantity('10001')).toBeNull()
    expect(missingCore({ ...emptyNutrients(), energy_kcal: 50, fat_g: 1 })).toEqual(['protein', 'carbs'])
  })

  it('moves between calendar days and guesses a meal', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(mealForHour(8)).toBe('breakfast')
    expect(mealForHour(13)).toBe('lunch')
    expect(mealForHour(19)).toBe('dinner')
    expect(mealForHour(23)).toBe('snack')
  })

  it('accepts only real calendar days the API takes', () => {
    expect(isIsoDate('2026-12-24')).toBe(true)
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2026-02-31')).toBe(false) // Date.parse accepts these and rolls them over
    expect(isIsoDate('2026-04-31')).toBe(false)
    expect(isIsoDate('2026-02-29')).toBe(false)
    expect(isIsoDate('2026-13-01')).toBe(false)
    expect(isIsoDate('2026-1-5')).toBe(false)
    expect(isIsoDate(null)).toBe(false)
    expect(isIsoDate('2000-01-01')).toBe(true)
    expect(isIsoDate('1999-12-31')).toBe(false)
    expect(isIsoDate('2100-12-31')).toBe(true)
    expect(isIsoDate('2101-01-01')).toBe(false)
  })
})
