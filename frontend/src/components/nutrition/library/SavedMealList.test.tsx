import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeEntry, makeFood, makeNutrients, makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import type { LogSavedMealResult, SavedMeal } from '../../../types/nutrition'
import { todayIso } from '../../../utils/dates'
import { SavedMealList } from './SavedMealList'

/** Stands in for every screen the list can lead to: shows where the app went and with what router state. */
function Where() {
  const location = useLocation()
  return (
    <>
      <p data-testid="location">{location.pathname + location.search}</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
    </>
  )
}

function renderList() {
  render(
    <MemoryRouter initialEntries={['/nutrition/library?tab=meals']}>
      <Routes>
        <Route path="/nutrition/library" element={<SavedMealList />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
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
/** Granola whose food was deleted: it cannot be logged, so it has no amount and no values. */
const deletedGranola = makePortionItem({ available: false, food: makeFood({ archived: true }), amount: null, nutrients: makeNutrients() })
const breakfast = makeSavedMeal({
  items: [makePortionItem(), milkItem],
  totals: makeNutrients({ energy_kcal: 542, protein_g: 17, carbs_g: 69.6, fat_g: 21.6, sugar_g: 20 }),
})
const partly = makeSavedMeal({
  id: 6,
  name: 'Late snack',
  items: [deletedGranola, milkItem],
  totals: makeNutrients({ energy_kcal: 92, protein_g: 7, carbs_g: 9.6, fat_g: 3.6 }),
})

describe('Saved meal list', () => {
  it('shows each meal with its number of items, calories and macros', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([partly, breakfast])
    renderList()

    const rows = within(await screen.findByRole('list', { name: 'Saved meals' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Late snack')).toBeInTheDocument()
    expect(within(rows[0]).getByText('2 items, 1 unavailable · 92 kcal')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Usual breakfast')).toBeInTheDocument()
    expect(within(rows[1]).getByText('2 items · 542 kcal')).toBeInTheDocument()
    expect(within(rows[1]).getByText('P 17 · C 69.6 · F 21.6')).toBeInTheDocument()

    expect(screen.getByRole('link', { name: /Usual breakfast/ })).toHaveAttribute('href', '/nutrition/meals/4')
    expect(screen.getByRole('link', { name: 'New meal' })).toHaveAttribute('href', '/nutrition/meals/new')
  })

  it('opens a meal’s editor and tells it that it was opened from the list', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    renderList()

    await userEvent.click(await screen.findByRole('link', { name: /Usual breakfast/ }))
    expect(screen.getByTestId('location')).toHaveTextContent('/nutrition/meals/4')
    expect(screen.getByTestId('state')).toHaveTextContent('{"fromLibrary":true}')
  })

  it('logs a meal to today in the chosen slot, then shows the diary', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    const log = vi
      .spyOn(nutritionApi, 'logSavedMeal')
      .mockResolvedValue({ entries: [makeEntry(), makeEntry({ id: 2 })], skipped: [] })
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(13)
    renderList()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Usual breakfast' }))
    const dialog = screen.getByRole('dialog', { name: 'Log Usual breakfast' })
    expect(within(dialog).getByText('This adds the meal to today’s diary.')).toBeInTheDocument()
    expect(within(within(dialog).getByRole('list', { name: 'Items in this meal' })).getAllByRole('listitem')).toHaveLength(2)
    // The slot starts at the one that fits the time of day: lunch at one o'clock.
    expect(within(dialog).getByRole('button', { name: 'Lunch' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(dialog).getByRole('button', { name: 'Add to Lunch' })).toBeInTheDocument()
    expect(log).not.toHaveBeenCalled()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Dinner' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to Dinner' }))
    expect(log).toHaveBeenCalledWith(4, { eaten_on: todayIso(), meal: 'dinner' })
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition')
    expect(screen.getByTestId('location').textContent).toBe('/nutrition')
  })

  it('tells the user which items were skipped and why before showing the diary', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([partly])
    vi.spyOn(nutritionApi, 'logSavedMeal').mockResolvedValue({
      entries: [makeEntry({ id: 2, food_name: 'Milk' })],
      skipped: [{ food_name: 'Granola', reason: 'This food was deleted.' }],
    })
    renderList()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Late snack' }))
    const dialog = screen.getByRole('dialog', { name: 'Log Late snack' })
    expect(within(dialog).getByText('1 item is unavailable and will be skipped.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Snack' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to Snack' }))

    expect(await within(dialog).findByRole('status')).toHaveTextContent('Added 1 item to Snack.')
    expect(within(dialog).queryByText('This adds the meal to today’s diary.')).not.toBeInTheDocument()
    expect(within(dialog).getByText('1 item was skipped:')).toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: 'Skipped items' })).toHaveTextContent('Granola: This food was deleted.')
    // The diary waits until the user has read it.
    expect(screen.queryByTestId('location')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /^Add to/ })).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Show the diary' }))
    expect(screen.getByTestId('location').textContent).toBe('/nutrition')
  })

  it('shows the API’s message when logging fails, shows that it is working and logs once', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    let resolve!: (result: LogSavedMealResult) => void
    const log = vi
      .spyOn(nutritionApi, 'logSavedMeal')
      .mockRejectedValueOnce(new ApiError(422, 'No item of this meal can be logged.'))
      .mockReturnValueOnce(new Promise((res) => (resolve = res)))
    renderList()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Usual breakfast' }))
    const dialog = screen.getByRole('dialog', { name: 'Log Usual breakfast' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lunch' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to Lunch' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No item of this meal can be logged.')
    expect(screen.queryByTestId('location')).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to Lunch' }))
    const busy = within(dialog).getByRole('button', { name: 'Adding…' })
    expect(busy).toBeDisabled()
    await userEvent.click(busy)
    expect(log).toHaveBeenCalledTimes(2)

    await act(async () => resolve({ entries: [makeEntry()], skipped: [] }))
    expect(screen.getByTestId('location').textContent).toBe('/nutrition')
  })

  it('explains what a saved meal is when there are none, and points at “Save as meal” on the diary', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([])
    renderList()

    expect(await screen.findByText(/No saved meals yet\./)).toHaveTextContent(/tap “Save as meal” under a meal in the diary/)
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'New meal' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/nutrition/meals/new')
    expect(screen.getByTestId('state')).toHaveTextContent('{"fromLibrary":true}')
  })

  it('shows Loading… until the meals arrive', async () => {
    let resolve!: (meals: SavedMeal[]) => void
    vi.spyOn(nutritionApi, 'savedMeals').mockReturnValue(new Promise((res) => (resolve = res)))
    renderList()

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText(/No saved meals yet/)).not.toBeInTheDocument()
    await act(async () => resolve([breakfast]))
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(screen.getByText('Usual breakfast')).toBeInTheDocument()
  })

  it('shows the API’s message when the meals cannot be loaded', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderList()
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })
})
