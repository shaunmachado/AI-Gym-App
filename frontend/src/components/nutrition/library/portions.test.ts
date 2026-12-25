import { describe, expect, it } from 'vitest'
import { makeFood, makeNutrients, makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import {
  blocksSave,
  divideNutrients,
  draftAmount,
  draftCounts,
  draftFromFood,
  draftFromItem,
  draftNutrients,
  draftProblem,
  draftTotals,
  itemCountText,
  itemProblem,
  mealSummary,
  parsePositive,
  portionText,
  problemText,
  recipePreview,
  sumNutrients,
  toPortionsIn,
} from './portions'

// Granola: 45 g a serving; 450 kcal, 10 g protein, 60 g carbs, 18 g fat and 20 g sugar per 100 g.
const granola = makeFood()
const milk = makeFood({
  id: 8,
  name: 'Milk',
  brand: null,
  basis: 'ml',
  serving_size: null,
  serving_label: null,
  per_100: makeNutrients({ energy_kcal: 46, protein_g: 3.5, carbs_g: 4.8, fat_g: 1.8 }),
})

describe('recipe preview', () => {
  it('adds up per-100 values times the amount, with a serving-based ingredient and a nutrient only one food has', () => {
    // 1.5 servings of 45 g = 67.5 g: 303.75 kcal, 6.75 P, 40.5 C, 12.15 F, 13.5 sugar.
    // 200 ml of milk: 92 kcal, 7 P, 9.6 C, 3.6 F, no sugar.
    const drafts = [draftFromFood(granola, 1.5, 'serving'), draftFromFood(milk, 200, 'ml')]
    const preview = recipePreview(drafts, 4, null)

    expect(preview.totals).toEqual(
      makeNutrients({ energy_kcal: 395.75, protein_g: 13.75, carbs_g: 50.1, fat_g: 15.75, sugar_g: 13.5 }),
    )
    // No ingredient has fiber, saturated fat or sodium: they stay empty instead of becoming 0.
    expect(preview.totals.fiber_g).toBeNull()
    expect(preview.perServing).toEqual(
      // 98.9375, 3.4375, 12.525, 3.9375 and 3.375, each rounded half up to 2 decimals.
      makeNutrients({ energy_kcal: 98.94, protein_g: 3.44, carbs_g: 12.53, fat_g: 3.94, sugar_g: 3.38 }),
    )
    expect(preview.perServing?.fiber_g).toBeNull()
    // 67.5 g + 200 ml (1 ml counts as 1 g), and a quarter of that.
    expect(preview.totalWeight).toBe(267.5)
    expect(preview.servingSize).toBe(66.88)
  })

  it('uses the cooked weight for the serving size when there is one', () => {
    const preview = recipePreview([draftFromFood(granola, 1.5, 'serving'), draftFromFood(milk, 200, 'ml')], 4, 230)
    expect(preview.totalWeight).toBe(230)
    expect(preview.servingSize).toBe(57.5)
    // The weight does not change what is in the dish.
    expect(preview.totals.energy_kcal).toBe(395.75)
    expect(preview.perServing?.energy_kcal).toBe(98.94)
  })

  it('rounds the amount of a serving-based ingredient before its totals, as the API does', () => {
    // A quarter of a 33.3 g serving at 539 kcal per 100 g: 8.33 g and 44.9 kcal, not 8.325 g and 44.87 kcal.
    const bar = makeFood({ serving_size: 33.3, per_100: makeNutrients({ energy_kcal: 539 }) })
    const draft = draftFromFood(bar, 0.25, 'serving')
    expect(draftAmount(draft)).toBe(8.33)
    expect(draftNutrients(draft)?.energy_kcal).toBe(44.9)
    expect(recipePreview([draft], 1, null).totalWeight).toBe(8.33)
  })

  it('rounds exact halves up per serving, where floats would land just below', () => {
    // 1 g at 435 kcal per 100 g is 4.35 kcal; halved that is 2.175, which is 2.18.
    const dense = makeFood({ serving_size: null, per_100: makeNutrients({ energy_kcal: 435, protein_g: 82.9 }) })
    const preview = recipePreview([draftFromFood(dense, 1, 'g')], 2, null)
    expect(preview.totals.energy_kcal).toBe(4.35)
    expect(preview.perServing?.energy_kcal).toBe(2.18)
    // 0.83 / 2 = 0.415, which is 0.42.
    expect(preview.totals.protein_g).toBe(0.83)
    expect(preview.perServing?.protein_g).toBe(0.42)
    expect(preview.servingSize).toBe(0.5)
  })

  it('has no values per serving until the number of servings is known, and no weight without ingredients', () => {
    expect(recipePreview([draftFromFood(granola, 100, 'g')], null, null).perServing).toBeNull()
    const empty = recipePreview([], 2, null)
    expect(empty.totals).toEqual(makeNutrients())
    expect(empty.totalWeight).toBeNull()
    expect(empty.servingSize).toBeNull()
  })

  it('keeps a deleted food in a recipe but leaves a food that cannot be worked out out of it', () => {
    const deleted = draftFromItem(makePortionItem({ available: false }), true)
    const gone = draftFromItem(makePortionItem({ id: 2, food: null, food_id: null, available: false }), true)
    const noServing = draftFromItem(
      makePortionItem({ id: 3, food: makeFood({ serving_size: null }), quantity: 2, unit: 'serving' }),
      false,
    )
    const preview = recipePreview([deleted, gone, noServing], 1, null)
    expect(preview.totals.energy_kcal).toBe(450)
    expect(preview.totalWeight).toBe(100)
  })
})

describe('totals', () => {
  it('sums without float drift and treats a missing value as 0 once any food has the nutrient', () => {
    const totals = sumNutrients([
      makeNutrients({ energy_kcal: 0.1, protein_g: 1.1 }),
      makeNutrients({ energy_kcal: 0.2 }),
      makeNutrients({ energy_kcal: 0.3, protein_g: 2.2 }),
    ])
    expect(totals.energy_kcal).toBe(0.6)
    expect(totals.protein_g).toBe(3.3)
    expect(totals.carbs_g).toBeNull()
  })

  it('divides by a fractional number of servings', () => {
    expect(divideNutrients(makeNutrients({ energy_kcal: 450, fat_g: 18 }), 2.5)).toEqual(
      makeNutrients({ energy_kcal: 180, fat_g: 7.2 }),
    )
  })

  it('leaves a deleted food out of a saved meal’s totals', () => {
    const drafts = [draftFromFood(milk, 200, 'ml'), draftFromItem(makePortionItem({ available: false }), true)]
    expect(draftTotals(drafts, 'meal').energy_kcal).toBe(92)
    expect(draftTotals(drafts, 'recipe').energy_kcal).toBe(542)
  })
})

describe('what is wrong with a row', () => {
  it('names the problem from the food as it is now', () => {
    const fine = draftFromFood(granola, 1, 'serving')
    const deleted = draftFromItem(makePortionItem({ available: false }), true)
    const gone = draftFromItem(makePortionItem({ food: null, food_id: null, available: false }), true)
    const noCalories = draftFromFood(makeFood({ per_100: makeNutrients({ protein_g: 3 }) }), 100, 'g')
    const noServing = draftFromFood(makeFood({ serving_size: null }), 2, 'serving')
    const otherBasis = draftFromFood(makeFood({ basis: 'ml' }), 100, 'g')

    for (const kind of ['recipe', 'meal'] as const) {
      expect(draftProblem(fine, kind)).toBeNull()
      expect(draftProblem(deleted, kind)).toBe('archived')
      expect(draftProblem(gone, kind)).toBe('gone')
      expect(draftProblem(noCalories, kind)).toBe('no-calories')
      expect(draftProblem(noServing, kind)).toBe('unit')
    }
    expect(problemText('unit', noServing)).toBe('This food no longer has a serving size.')
    expect(problemText('unit', otherBasis)).toBe('This food is now measured in ml, not g.')
    expect(problemText('archived', deleted)).toBe('This food was deleted.')
    const deletedRecipe = draftFromItem(makePortionItem({ available: false, food: makeFood({ source: 'recipe', recipe_id: 3 }) }), true)
    expect(problemText('archived', deletedRecipe)).toBe('This recipe was deleted.')

    // A deleted food may stay on its list; everything else has to be fixed before saving.
    for (const kind of ['recipe', 'meal'] as const) {
      expect([fine, deleted, gone, noCalories, noServing].map((draft) => blocksSave(draft, kind))).toEqual([false, false, true, true, true])
    }
    expect(draftCounts(deleted, 'recipe')).toBe(true)
    expect(draftCounts(deleted, 'meal')).toBe(false)
    expect(draftNutrients(noServing)).toBeNull()
  })

  it('in a saved meal a deleted food is only deleted, whatever else is wrong with its portion', () => {
    // Deleted after its serving size was taken away: the API keeps it in the meal with any portion and skips it when logging.
    const lostServing = makePortionItem({ available: false, food: makeFood({ serving_size: null, serving_label: null }), quantity: 1, unit: 'serving' })
    const deleted = draftFromItem(lostServing, true)
    expect(draftProblem(deleted, 'meal')).toBe('archived')
    expect(blocksSave(deleted, 'meal')).toBe(false)
    expect(draftCounts(deleted, 'meal')).toBe(false)

    // A portion that fits does not bring the food back: it is still skipped, so it still does not count.
    const changed = { ...deleted, quantity: 50, unit: 'g' as const }
    expect(draftProblem(changed, 'meal')).toBe('archived')
    expect(draftCounts(changed, 'meal')).toBe(false)
    expect(draftTotals([changed, draftFromFood(milk, 200, 'ml')], 'meal').energy_kcal).toBe(92)

    // Deleted with no calories: the same.
    const noCalories = draftFromItem(makePortionItem({ available: false, food: makeFood({ per_100: makeNutrients() }) }), true)
    expect(draftProblem(noCalories, 'meal')).toBe('archived')
    expect(blocksSave(noCalories, 'meal')).toBe(false)

    // A recipe works a deleted ingredient out again when it is saved, so there the portion has to fit.
    expect(draftProblem(deleted, 'recipe')).toBe('unit')
    expect(blocksSave(deleted, 'recipe')).toBe(true)
    // The same food while it still exists is something to fix.
    expect(draftProblem(draftFromItem(lostServing, false), 'meal')).toBe('unit')
  })

  it('reads why a saved-meal item is unavailable from its food', () => {
    expect(itemProblem(makePortionItem())).toBeNull()
    expect(itemProblem(makePortionItem({ available: false }))).toBe('archived')
    expect(itemProblem(makePortionItem({ available: false, food: makeFood({ serving_size: null }), unit: 'serving' }))).toBe('unit')
    expect(itemProblem(makePortionItem({ available: false, food: makeFood({ per_100: makeNutrients() }) }))).toBe('no-calories')
  })

  it('sends the rows as food, quantity and unit, without rows whose food no longer exists', () => {
    const gone = draftFromItem(makePortionItem({ food: null, food_id: null, available: false }), true)
    expect(toPortionsIn([draftFromFood(granola, 1.5, 'serving'), gone, draftFromFood(milk, 200, 'ml')])).toEqual([
      { food_id: 7, quantity: 1.5, unit: 'serving' },
      { food_id: 8, quantity: 200, unit: 'ml' },
    ])
  })
})

describe('texts and typed numbers', () => {
  it('parses a positive number up to a maximum', () => {
    expect(parsePositive('4', 1000)).toBe(4)
    expect(parsePositive(' 2,5 ', 1000)).toBe(2.5)
    expect(parsePositive('0', 1000)).toBeNull()
    expect(parsePositive('-1', 1000)).toBeNull()
    expect(parsePositive('0.001', 1000)).toBeNull()
    expect(parsePositive('1000.01', 1000)).toBeNull()
    expect(parsePositive('', 1000)).toBeNull()
    expect(parsePositive('four', 1000)).toBeNull()
  })

  it('writes a portion with and without its amount', () => {
    expect(portionText({ quantity: 1.5, unit: 'serving', amount: 67.5, basis: 'g' })).toBe('1.5 servings (67.5 g)')
    expect(portionText({ quantity: 1, unit: 'serving', amount: null, basis: 'g' })).toBe('1 serving')
    expect(portionText({ quantity: 250, unit: 'ml', amount: null, basis: 'ml' })).toBe('250 ml')
  })

  it('counts items and says how many are unavailable', () => {
    expect(itemCountText([makePortionItem()])).toBe('1 item')
    expect(itemCountText([makePortionItem(), makePortionItem({ id: 2, available: false })])).toBe('2 items, 1 unavailable')
  })

  it('sums a saved meal up in one line, without calories when nothing in it can be logged', () => {
    expect(mealSummary(makeSavedMeal())).toBe('1 item · 450 kcal')
    expect(mealSummary(makeSavedMeal({ items: [makePortionItem({ available: false })], totals: makeNutrients() }))).toBe(
      '1 item, 1 unavailable',
    )
  })
})
