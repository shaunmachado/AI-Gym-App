import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeEntry, makeFood, makeNutrients, makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import type { LogSavedMealResult, SavedMeal } from '../../../types/nutrition'
import { SavedMealPicker } from './SavedMealPicker'

const DATE = '2026-12-20'

function renderPicker() {
  const onLogged = vi.fn()
  render(
    <MemoryRouter>
      <SavedMealPicker date={DATE} initialMeal="lunch" onLogged={onLogged} />
    </MemoryRouter>,
  )
  return onLogged
}

const milk = makeFood({
  id: 8,
  name: 'Milk',
  brand: null,
  basis: 'ml',
  serving_size: null,
  serving_label: null,
  per_100: makeNutrients({ energy_kcal: 46, protein_g: 3.5, carbs_g: 4.8, fat_g: 1.8 }),
})
const milkItem = makePortionItem({
  id: 2,
  food: milk,
  quantity: 200,
  unit: 'ml',
  amount: 200,
  nutrients: makeNutrients({ energy_kcal: 92, protein_g: 7, carbs_g: 9.6, fat_g: 3.6 }),
})
/** An item that cannot be logged: no amount and no values, as the API returns it. */
const unavailable = (overrides: Parameters<typeof makePortionItem>[0] = {}) =>
  makePortionItem({ available: false, amount: null, nutrients: makeNutrients(), ...overrides })
/** An item whose food was deleted: the API still returns the food, which says so itself. */
const deleted = (food: Parameters<typeof makeFood>[0] = {}, overrides: Parameters<typeof makePortionItem>[0] = {}) =>
  unavailable({ food: makeFood({ archived: true, ...food }), ...overrides })

const breakfast = makeSavedMeal({
  items: [makePortionItem({ quantity: 1.5, unit: 'serving', amount: 67.5, nutrients: makeNutrients({ energy_kcal: 303.75 }) }), milkItem],
  totals: makeNutrients({ energy_kcal: 395.75, protein_g: 13.75, carbs_g: 50.1, fat_g: 15.75, sugar_g: 13.5 }),
})
const partly = makeSavedMeal({
  id: 6,
  name: 'Late snack',
  items: [
    deleted(),
    unavailable({ id: 3, food: makeFood({ id: 9, name: 'Protein bar', brand: null, serving_size: null }), quantity: 1, unit: 'serving' }),
    milkItem,
  ],
  totals: makeNutrients({ energy_kcal: 92, protein_g: 7, carbs_g: 9.6, fat_g: 3.6 }),
})
const nothingLeft = makeSavedMeal({ id: 7, name: 'Old favourite', items: [deleted()], totals: makeNutrients() })

describe('Saved meal picker', () => {
  it('lists the saved meals with their totals', async () => {
    const load = vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([partly, nothingLeft, breakfast])
    renderPicker()

    const rows = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(load).toHaveBeenCalledTimes(1)
    expect(rows).toHaveLength(3)
    expect(within(rows[0]).getByText('Late snack')).toBeInTheDocument()
    expect(within(rows[0]).getByText('3 items, 2 unavailable · 92 kcal')).toBeInTheDocument()
    // Nothing in it can be logged, so it has no calories or macros to show.
    expect(within(rows[1]).getByText('1 item, 1 unavailable')).toBeInTheDocument()
    expect(within(rows[1]).queryByText(/kcal|P –/)).not.toBeInTheDocument()
    expect(within(rows[2]).getByText('Usual breakfast')).toBeInTheDocument()
    expect(within(rows[2]).getByText('2 items · 396 kcal')).toBeInTheDocument()
    expect(within(rows[2]).getByText('P 13.8 · C 50.1 · F 15.8')).toBeInTheDocument()
  })

  it('shows the chosen meal’s items, starts on the given slot and logs to that day at once', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    const log = vi
      .spyOn(nutritionApi, 'logSavedMeal')
      .mockResolvedValue({ entries: [makeEntry(), makeEntry({ id: 2 })], skipped: [] })
    const onLogged = renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Usual breakfast/ }))
    expect(screen.getByRole('heading', { name: 'Usual breakfast' })).toBeInTheDocument()
    const items = within(screen.getByRole('list', { name: 'Items in this meal' })).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('Granola')).toBeInTheDocument()
    expect(within(items[0]).getByText('1.5 servings (67.5 g) · Crunchy Co')).toBeInTheDocument()
    expect(within(items[0]).getByText('304 kcal')).toBeInTheDocument()
    expect(within(items[1]).getByText('200 ml')).toBeInTheDocument()
    expect(screen.getByText('Total: 396 kcal · P 13.8 · C 50.1 · F 15.8')).toBeInTheDocument()
    expect(screen.queryByText(/Unavailable/)).not.toBeInTheDocument()

    expect(within(screen.getByRole('group', { name: 'Meal' })).getByRole('button', { name: 'Lunch' })).toHaveAttribute('aria-pressed', 'true')
    expect(log).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(log).toHaveBeenCalledWith(4, { eaten_on: DATE, meal: 'lunch' })
    expect(onLogged).toHaveBeenCalledTimes(1)
  })

  it('logs to the slot the user changed to', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    const log = vi.spyOn(nutritionApi, 'logSavedMeal').mockResolvedValue({ entries: [makeEntry()], skipped: [] })
    const onLogged = renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Usual breakfast/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Breakfast' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add to Breakfast' }))
    expect(log).toHaveBeenCalledWith(4, { eaten_on: DATE, meal: 'breakfast' })
    expect(onLogged).toHaveBeenCalledTimes(1)
  })

  it('marks unavailable items with what is wrong, and shows what the API skipped before continuing', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([partly])
    const log = vi.spyOn(nutritionApi, 'logSavedMeal').mockResolvedValue({
      entries: [makeEntry({ id: 2, food_name: 'Milk' })],
      skipped: [
        { food_name: 'Granola', reason: 'The food was deleted.' },
        { food_name: 'Protein bar', reason: 'The food has no serving size any more.' },
      ],
    })
    const onLogged = renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Late snack/ }))
    const items = within(screen.getByRole('list', { name: 'Items in this meal' })).getAllByRole('listitem')
    expect(within(items[0]).getByText('Unavailable: This food was deleted.')).toBeInTheDocument()
    expect(within(items[0]).queryByText(/kcal/)).not.toBeInTheDocument()
    expect(within(items[1]).getByText('Unavailable: This food no longer has a serving size.')).toBeInTheDocument()
    expect(within(items[1]).getByText('1 serving')).toBeInTheDocument()
    expect(within(items[2]).queryByText(/Unavailable/)).not.toBeInTheDocument()
    expect(screen.getByText('2 items are unavailable and will be skipped.')).toBeInTheDocument()
    expect(screen.getByText('Total: 92 kcal · P 7 · C 9.6 · F 3.6')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(log).toHaveBeenCalledWith(6, { eaten_on: DATE, meal: 'lunch' })
    expect(await screen.findByRole('status')).toHaveTextContent('Added 1 item to Lunch.')
    expect(screen.getByText('2 items were skipped:')).toBeInTheDocument()
    const skipped = within(screen.getByRole('list', { name: 'Skipped items' })).getAllByRole('listitem')
    expect(skipped[0]).toHaveTextContent('Granola: The food was deleted.')
    expect(skipped[1]).toHaveTextContent('Protein bar: The food has no serving size any more.')
    // Nothing more can be logged from here, and the day waits until the user has read it.
    expect(onLogged).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Add to/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose a different meal' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onLogged).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('says that a food was deleted whatever else is wrong with it, and never that a food that exists was', async () => {
    const meal = makeSavedMeal({
      id: 8,
      name: 'Leftovers',
      items: [
        // Each lost something before it was deleted: its serving size, its unit, its calories.
        deleted({ id: 9, name: 'Protein bar', serving_size: null, serving_label: null }, { id: 1, quantity: 1, unit: 'serving' }),
        deleted({ id: 10, name: 'Oat drink', basis: 'ml' }, { id: 2 }),
        deleted({ id: 11, name: 'Mystery powder', per_100: makeNutrients({ protein_g: 80 }) }, { id: 3 }),
        deleted({ id: 30, source: 'recipe', name: 'Overnight oats', recipe_id: 3, serving_size: null }, { id: 4, unit: 'serving' }),
        // This one exists, has calories and fits its unit: the API will not log it for another reason.
        unavailable({ id: 5, food: makeFood({ id: 12, name: 'Sprinkles', serving_size: 0.4 }), quantity: 0.01, unit: 'serving' }),
        milkItem,
      ],
      totals: makeNutrients({ energy_kcal: 92, protein_g: 7, carbs_g: 9.6, fat_g: 3.6 }),
    })
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([meal])
    renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Leftovers/ }))
    const items = within(screen.getByRole('list', { name: 'Items in this meal' })).getAllByRole('listitem')
    for (const item of items.slice(0, 3)) expect(within(item).getByText('Unavailable: This food was deleted.')).toBeInTheDocument()
    expect(within(items[3]).getByText('Unavailable: This recipe was deleted.')).toBeInTheDocument()
    expect(within(items[4]).getByText('Unavailable: This food cannot be logged right now.')).toBeInTheDocument()
    expect(within(items[4]).queryByText(/kcal/)).not.toBeInTheDocument()
    expect(screen.queryByText(/no longer has a serving size|is now measured in|has no calories/)).not.toBeInTheDocument()
    expect(screen.getByText('5 items are unavailable and will be skipped.')).toBeInTheDocument()
  })

  it('cannot log a meal with no available item and says why', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([nothingLeft])
    const log = vi.spyOn(nutritionApi, 'logSavedMeal')
    renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Old favourite/ }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'This meal cannot be logged because none of its items are available right now. Edit the meal to put other foods in it.',
    )
    expect(screen.getByText('Unavailable: This food was deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add to/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Meal' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit this meal' })).toHaveAttribute('href', '/nutrition/meals/7')
    expect(log).not.toHaveBeenCalled()

    // The other meals are one tap away.
    await userEvent.click(screen.getByRole('button', { name: 'Choose a different meal' }))
    expect(screen.getByRole('button', { name: /Old favourite/ })).toBeInTheDocument()
  })

  it('shows the API’s message when logging fails, shows that it is working and logs once', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    let resolve!: (result: LogSavedMealResult) => void
    const log = vi
      .spyOn(nutritionApi, 'logSavedMeal')
      .mockRejectedValueOnce(new ApiError(422, 'No item of this meal can be logged.'))
      .mockReturnValueOnce(new Promise((res) => (resolve = res)))
    const onLogged = renderPicker()

    await userEvent.click(await screen.findByRole('button', { name: /Usual breakfast/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No item of this meal can be logged.')
    expect(onLogged).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    const busy = screen.getByRole('button', { name: 'Adding…' })
    expect(busy).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(busy)
    // The slot cannot change under a request that is on its way.
    await userEvent.click(screen.getByRole('button', { name: 'Dinner' }))
    expect(screen.getByRole('button', { name: 'Lunch' })).toHaveAttribute('aria-pressed', 'true')
    expect(log).toHaveBeenCalledTimes(2)

    await act(async () => resolve({ entries: [makeEntry()], skipped: [] }))
    expect(onLogged).toHaveBeenCalledTimes(1)
  })

  it('says what a saved meal is when there are none, with a link to create one', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([])
    renderPicker()

    expect(await screen.findByText(/No saved meals yet\. A saved meal is a group of foods you often eat together/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create a meal' })).toHaveAttribute('href', '/nutrition/meals/new')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows Loading… until the meals arrive, and the API’s message when they cannot be loaded', async () => {
    let reject!: (error: unknown) => void
    vi.spyOn(nutritionApi, 'savedMeals').mockReturnValue(new Promise<SavedMeal[]>((_, rej) => (reject = rej)))
    renderPicker()

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText(/No saved meals yet/)).not.toBeInTheDocument()
    await act(async () => reject(new ApiError(500, 'Server exploded')))
    expect(screen.getByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  })
})
