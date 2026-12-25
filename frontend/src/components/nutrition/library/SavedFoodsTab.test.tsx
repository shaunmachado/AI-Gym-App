import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeCustomFood, makeFood, makeNutrients, makeRecipe } from '../../../test/nutritionFixtures'
import type { AddFoodState } from './links'
import { SavedFoodsTab } from './SavedFoodsTab'

const granola = makeFood({ is_saved: true })
const hummus = makeCustomFood({ is_saved: true, per_100: makeNutrients({ energy_kcal: 166.4, protein_g: 8 }) })
const oats = { ...makeRecipe().food, is_saved: true }

/** Stands in for the Add food screen: shows which food it was opened with. */
function AddFoodProbe() {
  const state = useLocation().state as AddFoodState | null
  return <h1>Add food opened for {state?.food ? `${state.food.name} (${state.food.id})` : 'no food'}</h1>
}

function renderTab() {
  render(
    <MemoryRouter initialEntries={['/nutrition/library']}>
      <Routes>
        <Route path="/nutrition/library" element={<SavedFoodsTab />} />
        <Route path="/nutrition/add" element={<AddFoodProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const rows = async () => within(await screen.findByRole('list', { name: 'Saved foods' })).getAllByRole('listitem')

describe('SavedFoodsTab', () => {
  it('lists the starred foods with their calories per 100', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, hummus, oats])
    renderTab()
    expect(screen.getByText('Loading…')).toBeInTheDocument()

    const [first, second, third] = await rows()
    expect(search).toHaveBeenCalledExactlyOnceWith('', 100, 'saved')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(within(first).getByText('Granola')).toBeInTheDocument()
    expect(within(first).getByText('450 kcal per 100 g · Crunchy Co')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(second).getByText('166 kcal per 100 g · My food')).toBeInTheDocument()
    expect(within(third).getByText('450 kcal per 100 g · Recipe')).toBeInTheDocument()
  })

  it('names the buttons of two foods with the same name by their brand', async () => {
    const alpha = makeFood({ id: 21, name: 'Greek yogurt', brand: 'Alpha', is_saved: true })
    const beta = makeFood({ id: 22, name: 'Greek yogurt', brand: 'Beta', is_saved: true })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([alpha, beta])
    renderTab()

    const list = await screen.findByRole('list', { name: 'Saved foods' })
    expect(within(list).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Log Greek yogurt, Alpha',
      'Remove Greek yogurt, Alpha from saved',
      'Log Greek yogurt, Beta',
      'Remove Greek yogurt, Beta from saved',
    ])
  })

  it('tells two foods with the same name and brand apart by their row, and logs the one that was asked for', async () => {
    // A shop product, the user's own food and a recipe can all be called the same.
    const shop = makeFood({ id: 21, name: 'Granola', brand: null, is_saved: true })
    const own = makeCustomFood({ id: 22, name: 'Granola', brand: null, is_saved: true })
    const branded = makeFood({ id: 23, name: 'Granola', brand: 'Crunchy Co', is_saved: true })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([shop, branded, own])
    const unsave = vi.spyOn(nutritionApi, 'unsaveFood').mockResolvedValue(undefined)
    renderTab()

    const list = await screen.findByRole('list', { name: 'Saved foods' })
    const labels = () => within(list).getAllByRole('button').map((button) => button.getAttribute('aria-label'))
    expect(labels()).toEqual([
      'Log Granola, row 1',
      'Remove Granola, row 1 from saved',
      'Log Granola, Crunchy Co',
      'Remove Granola, Crunchy Co from saved',
      'Log Granola, row 3',
      'Remove Granola, row 3 from saved',
    ])

    // A food that was taken off stays in its row until the list is loaded again, so the names stay as they are.
    await userEvent.click(screen.getByRole('button', { name: 'Remove Granola, row 3 from saved' }))
    expect(unsave).toHaveBeenCalledExactlyOnceWith(22)
    expect(await screen.findByRole('button', { name: 'Save Granola, row 3' })).toHaveAttribute('aria-pressed', 'false')
    expect(labels()[1]).toBe('Remove Granola, row 1 from saved')

    await userEvent.click(screen.getByRole('button', { name: 'Log Granola, row 3' }))
    expect(screen.getByRole('heading', { name: 'Add food opened for Granola (22)' })).toBeInTheDocument()
  })

  it('opens the Add food screen on the portion step of the food that is logged', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, hummus])
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Home-made hummus' }))
    expect(screen.getByRole('heading', { name: 'Add food opened for Home-made hummus (12)' })).toBeInTheDocument()
  })

  it('takes a food off the saved foods with its star, and keeps the row so it can be put back', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, hummus])
    const unsave = vi.spyOn(nutritionApi, 'unsaveFood').mockResolvedValue(undefined)
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue(granola)
    renderTab()

    const [first, second] = await rows()
    await userEvent.click(within(first).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' }))

    expect(unsave).toHaveBeenCalledExactlyOnceWith(7)
    expect(await within(first).findByText('Removed from saved. Tap the star to keep it.')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Save Granola, Crunchy Co' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(second).getByRole('button', { name: 'Remove Home-made hummus from saved' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(within(first).getByRole('button', { name: 'Save Granola, Crunchy Co' }))
    expect(save).toHaveBeenCalledExactlyOnceWith(7)
    expect(await within(first).findByText('450 kcal per 100 g · Crunchy Co')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the food saved and shows the API message when taking it off fails', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    vi.spyOn(nutritionApi, 'unsaveFood').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderTab()

    const [row] = await rows()
    await userEvent.click(within(row).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' }))

    expect(await within(row).findByRole('alert')).toHaveTextContent('Server exploded')
    expect(within(row).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(row).getByText('450 kcal per 100 g · Crunchy Co')).toBeInTheDocument()
  })

  it('explains how to star a food when nothing is saved', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    renderTab()

    expect(await screen.findByText('No saved foods yet.')).toBeInTheDocument()
    expect(screen.getByText(/Tap the star next to a food in the search results/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Search foods' })).toHaveAttribute('href', '/nutrition/add')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows the API message when the list cannot be loaded, and loads it on Try again', async () => {
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockRejectedValueOnce(new ApiError(500, 'Database is down'))
      .mockResolvedValueOnce([granola])
    renderTab()

    expect(await screen.findByRole('alert')).toHaveTextContent('Database is down')
    expect(screen.queryByText('No saved foods yet.')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await rows()).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('says when the list stops at the first 100', async () => {
    const many = Array.from({ length: 100 }, (_, index) => makeFood({ id: index + 1, name: `Food ${index + 1}`, is_saved: true }))
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue(many)
    renderTab()

    expect(await rows()).toHaveLength(100)
    expect(screen.getByText(/These are the first 100\./)).toBeInTheDocument()
  })
})
