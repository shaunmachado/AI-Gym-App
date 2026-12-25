import { describe, expect, it } from 'vitest'
import { makeFood, makeNutrients, makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import {
  blocksSave,
  divideNutrients,
  draftAmount,
  draftCounts,
  draftFromFood,
  draftFromIngredient,
  draftFromItem,
  draftNutrients,
  draftProblem,
  draftTotals,
  draftRows,
  isPortionRows,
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
/** An item whose food was deleted, as the API returns it: the food is still there and says so itself. */
const deletedItem = (food: Parameters<typeof makeFood>[0] = {}, item: Parameters<typeof makePortionItem>[0] = {}) =>
  makePortionItem({ available: false, food: makeFood({ archived: true, ...food }), ...item })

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
    const deleted = draftFromItem(deletedItem())
    const gone = draftFromItem(makePortionItem({ id: 2, food: null, food_id: null, available: false }))
    const noServing = draftFromItem(makePortionItem({ id: 3, food: makeFood({ serving_size: null }), quantity: 2, unit: 'serving' }))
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
    const drafts = [draftFromFood(milk, 200, 'ml'), draftFromItem(deletedItem())]
    expect(draftTotals(drafts, 'meal').energy_kcal).toBe(92)
    expect(draftTotals(drafts, 'recipe').energy_kcal).toBe(542)
  })
})

describe('what is wrong with a row', () => {
  it('names the problem from the food as it is now', () => {
    const fine = draftFromFood(granola, 1, 'serving')
    const deleted = draftFromItem(deletedItem())
    const gone = draftFromItem(makePortionItem({ food: null, food_id: null, available: false }))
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
    const deletedRecipe = draftFromItem(deletedItem({ source: 'recipe', recipe_id: 3 }))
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
    const lostServing = { serving_size: null, serving_label: null }
    const deleted = draftFromItem(deletedItem(lostServing, { quantity: 1, unit: 'serving' }))
    expect(draftProblem(deleted, 'meal')).toBe('archived')
    expect(blocksSave(deleted, 'meal')).toBe(false)
    expect(draftCounts(deleted, 'meal')).toBe(false)

    // A portion that fits does not bring the food back: it is still skipped, so it still does not count.
    const changed = { ...deleted, quantity: 50, unit: 'g' as const }
    expect(draftProblem(changed, 'meal')).toBe('archived')
    expect(draftCounts(changed, 'meal')).toBe(false)
    expect(draftTotals([changed, draftFromFood(milk, 200, 'ml')], 'meal').energy_kcal).toBe(92)

    // Deleted with no calories: the same.
    const noCalories = draftFromItem(deletedItem({ per_100: makeNutrients() }))
    expect(draftProblem(noCalories, 'meal')).toBe('archived')
    expect(blocksSave(noCalories, 'meal')).toBe(false)
    expect(draftCounts(noCalories, 'meal')).toBe(false)

    // A recipe works a deleted ingredient out again when it is saved, so there the portion has to fit.
    expect(draftProblem(deleted, 'recipe')).toBe('unit')
    expect(blocksSave(deleted, 'recipe')).toBe(true)
    // Once it fits, the ingredient is only deleted: it stays, and it counts.
    expect(draftProblem(changed, 'recipe')).toBe('archived')
    expect(blocksSave(changed, 'recipe')).toBe(false)
    expect(draftCounts(changed, 'recipe')).toBe(true)
    // The same food while it still exists is something to fix.
    const existing = draftFromItem(makePortionItem({ available: false, food: makeFood(lostServing), quantity: 1, unit: 'serving' }))
    expect(draftProblem(existing, 'meal')).toBe('unit')
    expect(blocksSave(existing, 'meal')).toBe(true)
  })

  it('reads a deleted recipe ingredient that lost its serving size as the amount the recipe has stored', () => {
    const lostServing = { serving_size: null, serving_label: null }
    // 2 servings of 45 g when the recipe was saved: the ingredient still has that serving size and the 90 g.
    const stored = { serving_size: 45, quantity: 2, unit: 'serving' as const, amount: 90 }
    const row = draftFromIngredient(deletedItem(lostServing, stored))
    expect(row).toMatchObject({ name: 'Granola', quantity: 90, unit: 'g' })
    // The API takes that portion of a deleted food, so the row is a deleted food like any other: it stays, and it counts.
    expect(draftProblem(row, 'recipe')).toBe('archived')
    expect(blocksSave(row, 'recipe')).toBe(false)
    expect(draftCounts(row, 'recipe')).toBe(true)
    expect(draftNutrients(row)?.energy_kcal).toBe(405)
    expect(recipePreview([row], 1, null).totalWeight).toBe(90)
    expect(toPortionsIn([row])).toEqual([{ food_id: 7, quantity: 90, unit: 'g' }])
    // A food measured in ml comes in ml.
    const inMl = draftFromIngredient(deletedItem({ ...lostServing, basis: 'ml' }, { ...stored, serving_size: 250, amount: 500 }))
    expect(inMl).toMatchObject({ quantity: 500, unit: 'ml' })

    // Every other ingredient is the row it was saved as.
    const asSaved = (item: ReturnType<typeof makePortionItem>) => {
      const draft = draftFromIngredient(item)
      expect(draft).toMatchObject({ quantity: item.quantity, unit: item.unit })
      return draft
    }
    // Deleted with its serving size, or entered in grams: the portion still fits the food.
    expect(draftProblem(asSaved(deletedItem({}, stored)), 'recipe')).toBe('archived')
    expect(draftProblem(asSaved(deletedItem(lostServing, { quantity: 80, unit: 'g', amount: 80 })), 'recipe')).toBe('archived')
    // The food still exists: its serving size can be put back, or the portion changed, so the row asks.
    expect(draftProblem(asSaved(makePortionItem({ food: makeFood(lostServing), ...stored })), 'recipe')).toBe('unit')
    // The food no longer exists.
    expect(draftProblem(asSaved(makePortionItem({ food: null, food_id: null, available: false, ...stored })), 'recipe')).toBe('gone')

    // The stored amount cannot stand in when it is in another unit than the food has now (g, and the food went to ml)…
    const otherBasis = asSaved(deletedItem({ ...lostServing, basis: 'ml' }, { ...stored, basis: 'g' }))
    expect(draftProblem(otherBasis, 'recipe')).toBe('unit')
    expect(blocksSave(otherBasis, 'recipe')).toBe(true)
    // …or when it is more than the API takes as a quantity. 10000 is still taken.
    const tooMuch = asSaved(deletedItem(lostServing, { ...stored, quantity: 300, amount: 13500 }))
    expect(draftProblem(tooMuch, 'recipe')).toBe('unit')
    expect(draftFromIngredient(deletedItem(lostServing, { ...stored, serving_size: 5000, amount: 10000 }))).toMatchObject({
      quantity: 10000,
      unit: 'g',
    })
    // Such a row says that its food was deleted: nothing about the food can be put right, only the portion.
    expect(problemText('unit', otherBasis)).toBe('This food was deleted and no longer has a serving size.')
    const inGrams = asSaved(deletedItem({ basis: 'ml' }, { basis: 'g', quantity: 80, unit: 'g', amount: 80 }))
    expect(draftProblem(inGrams, 'recipe')).toBe('unit')
    expect(problemText('unit', inGrams)).toBe('This food was deleted and is measured in ml, not g.')

    // A saved meal's item is not read this way: a deleted food stays there with any portion.
    expect(draftFromItem(deletedItem(lostServing, stored))).toMatchObject({ quantity: 2, unit: 'serving' })
  })

  it('takes only the food’s own word for it that the food was deleted', () => {
    // The API says that this item cannot be logged, and its food says that it still exists: the row is not a deleted food.
    const unexplained = draftFromItem(makePortionItem({ available: false }))
    for (const kind of ['recipe', 'meal'] as const) {
      expect(draftProblem(unexplained, kind)).toBeNull()
      expect(draftCounts(unexplained, kind)).toBe(true)
    }
    // A food that is picked exists, so a row made from it is never a deleted one.
    expect(draftProblem(draftFromFood(granola, 1, 'serving'), 'meal')).toBeNull()
  })

  it('reads why a saved-meal item is unavailable from its food, and a deleted food is deleted before anything else', () => {
    expect(itemProblem(makePortionItem())).toBeNull()
    expect(itemProblem(deletedItem())).toBe('archived')
    expect(itemProblem(makePortionItem({ available: false, food: makeFood({ serving_size: null }), unit: 'serving' }))).toBe('unit')
    expect(itemProblem(makePortionItem({ available: false, food: makeFood({ per_100: makeNutrients() }) }))).toBe('no-calories')
    expect(itemProblem(makePortionItem({ available: false, food: null, food_id: null }))).toBe('gone')

    // It lost its serving size, its unit or its calories, and then it was deleted.
    const lostServing = deletedItem({ serving_size: null, serving_label: null }, { quantity: 1, unit: 'serving' })
    expect(itemProblem(lostServing)).toBe('archived')
    expect(problemText('archived', lostServing)).toBe('This food was deleted.')
    expect(itemProblem(deletedItem({ basis: 'ml' }))).toBe('archived')
    expect(itemProblem(deletedItem({ per_100: makeNutrients() }))).toBe('archived')
    const deletedRecipe = deletedItem({ source: 'recipe', recipe_id: 3, serving_size: null }, { unit: 'serving' })
    expect(problemText(itemProblem(deletedRecipe) ?? 'gone', deletedRecipe)).toBe('This recipe was deleted.')
  })

  it('does not call a food deleted when the API will not log it for a reason the food does not show', () => {
    // The food exists, has calories and fits its unit: what is left is a portion the API cannot store.
    const unexplained = makePortionItem({ available: false })
    expect(itemProblem(unexplained)).toBe('unavailable')
    expect(problemText('unavailable', unexplained)).toBe('This food cannot be logged right now.')
  })

  it('reads kept rows back only when each food says whether it was deleted', () => {
    const rows = draftRows([draftFromFood(granola, 1.5, 'serving'), draftFromItem(deletedItem())])
    const kept: unknown = JSON.parse(JSON.stringify(rows))
    expect(isPortionRows(kept)).toBe(true)
    expect(kept).toEqual(rows)
    // Nothing but the food says that a row is a deleted food.
    expect(Object.keys(rows[1]).sort()).toEqual(['brand', 'food', 'name', 'quantity', 'unit'])
    expect(rows[1].food?.archived).toBe(true)

    // A row whose food does not say (kept by an older version of the editor) could be shown as a food that still exists.
    const silent: Record<string, unknown> = { ...granola }
    delete silent.archived
    expect(isPortionRows([{ ...rows[0], food: silent }])).toBe(false)
    expect(isPortionRows([{ ...rows[0], food: { ...granola, archived: 'no' } }])).toBe(false)
    // A row whose food is gone has no food to ask.
    expect(isPortionRows([{ ...rows[0], food: null }])).toBe(true)
  })

  it('sends the rows as food, quantity and unit, without rows whose food no longer exists', () => {
    const gone = draftFromItem(makePortionItem({ food: null, food_id: null, available: false }))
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
