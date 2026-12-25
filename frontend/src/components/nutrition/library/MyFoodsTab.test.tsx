import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeCustomFood, makeNutrients } from '../../../test/nutritionFixtures'
import type { Food } from '../../../types/nutrition'
import type { AddFoodState } from './links'
import { MyFoodsTab } from './MyFoodsTab'

const hummus = makeCustomFood({ brand: 'Deli corner', per_100: makeNutrients({ energy_kcal: 166, protein_g: 8, carbs_g: 14, fat_g: 9.6 }) })
const soup = makeCustomFood({ id: 13, name: 'Lentil soup', serving_size: null, serving_label: null, per_100: makeNutrients({ energy_kcal: 80 }) })

/** Stands in for the Add food screen: shows which food it was opened with. */
function AddFoodProbe() {
  const state = useLocation().state as AddFoodState | null
  return <h1>Add food opened for {state?.food ? `${state.food.name} (${state.food.id})` : 'no food'}</h1>
}

function renderTab() {
  render(
    <MemoryRouter initialEntries={['/nutrition/library?tab=foods']}>
      <Routes>
        <Route path="/nutrition/library" element={<MyFoodsTab />} />
        <Route path="/nutrition/add" element={<AddFoodProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const list = () => screen.findByRole('list', { name: 'My foods' })

describe('MyFoodsTab', () => {
  it('lists the hand-entered foods with their calories per 100', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus, soup])
    renderTab()
    expect(screen.getByText('Loading…')).toBeInTheDocument()

    const [first, second] = within(await list()).getAllByRole('listitem')
    expect(search).toHaveBeenCalledExactlyOnceWith('', 100, 'custom')
    expect(within(first).getByText('Home-made hummus')).toBeInTheDocument()
    expect(within(first).getByText('166 kcal per 100 g · Deli corner')).toBeInTheDocument()
    expect(within(second).getByText('80 kcal per 100 g')).toBeInTheDocument()
    for (const name of ['Log Lentil soup', 'Edit Lentil soup', 'Delete Lentil soup'])
      expect(within(second).getByRole('button', { name })).toBeInTheDocument()
  })

  it('opens the Add food screen on the portion step of the food that is logged', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus, soup])
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Lentil soup' }))
    expect(screen.getByRole('heading', { name: 'Add food opened for Lentil soup (13)' })).toBeInTheDocument()
  })

  it('says how to add a food when there are none, and creates one', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([]).mockResolvedValueOnce([soup])
    const create = vi.spyOn(nutritionApi, 'createFood').mockResolvedValue(soup)
    renderTab()

    expect(await screen.findByText('No foods of your own yet.')).toBeInTheDocument()
    expect(screen.getByText(/Tap New food to enter one from its label/)).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'New food' }))
    const dialog = screen.getByRole('dialog', { name: 'New food' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lentil soup')
    await userEvent.type(within(dialog).getByLabelText('Calories (kcal)'), '80')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save food' }))

    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: 'Lentil soup',
      brand: null,
      barcode: null,
      basis: 'g',
      serving_size: null,
      serving_label: null,
      per_100: { energy_kcal: 80 },
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(within(await list()).getByText('Lentil soup')).toBeInTheDocument()
    expect(screen.queryByText('No foods of your own yet.')).not.toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('closes the new food form without saving on Cancel', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus])
    const create = vi.spyOn(nutritionApi, 'createFood')
    renderTab()
    await list()

    await userEvent.click(screen.getByRole('button', { name: 'New food' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'New food' })).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('edits a food in the form and loads the list again', async () => {
    const renamed = { ...hummus, name: 'Hummus', brand: null }
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus, soup]).mockResolvedValueOnce([renamed, soup])
    const update = vi.spyOn(nutritionApi, 'updateFood').mockResolvedValue(renamed)
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Home-made hummus' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit food' })
    const name = within(dialog).getByLabelText('Name')
    expect(name).toHaveValue('Home-made hummus')
    expect(within(dialog).getByLabelText('Calories (kcal)')).toHaveValue('166')
    await userEvent.clear(name)
    await userEvent.type(name, 'Hummus')
    await userEvent.clear(within(dialog).getByLabelText('Brand (optional)'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(update).toHaveBeenCalledExactlyOnceWith(12, expect.objectContaining({ name: 'Hummus', brand: null, serving_size: 45 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Hummus')).toBeInTheDocument()
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('deletes a food only after confirming, and says that diary entries are kept', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus, soup]).mockResolvedValueOnce([soup])
    const remove = vi.spyOn(nutritionApi, 'deleteFood').mockResolvedValue(undefined)
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus' }))
    let dialog = screen.getByRole('dialog', { name: 'Delete food?' })
    expect(dialog).toHaveTextContent('Delete Home-made hummus?')
    expect(dialog).toHaveTextContent('Diary entries you already logged with it are kept.')
    expect(remove).not.toHaveBeenCalled()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()
    expect(screen.getByText('Home-made hummus')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete Home-made hummus' }))
    dialog = screen.getByRole('dialog', { name: 'Delete food?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(remove).toHaveBeenCalledExactlyOnceWith(12)
    await waitFor(() => expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('keeps the list on screen while it loads again after a change', async () => {
    let finish!: (foods: Food[]) => void
    const reloaded = new Promise<Food[]>((resolve) => (finish = resolve))
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus, soup]).mockReturnValueOnce(reloaded)
    vi.spyOn(nutritionApi, 'deleteFood').mockResolvedValue(undefined)
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // The new list has not arrived yet: the old one is still there, not replaced by "Loading…".
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()

    await act(async () => finish([soup]))
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
  })

  it('shows why a delete failed and keeps the food', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus])
    vi.spyOn(nutritionApi, 'deleteFood').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete food?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server exploded')
    expect(within(await list()).getByText('Home-made hummus')).toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('treats deleting a food that is already gone as done', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus]).mockResolvedValueOnce([])
    vi.spyOn(nutritionApi, 'deleteFood').mockRejectedValue(new ApiError(404, 'Food not found'))
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('No foods of your own yet.')).toBeInTheDocument()
  })

  it('has a filter box once the list is long, and filters through the API', async () => {
    const eight = Array.from({ length: 8 }, (_, index) => makeCustomFood({ id: 20 + index, name: `Food ${index + 1}` }))
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockImplementation(async (query = '') => (query === 'hum' ? [hummus] : query ? [] : eight))
    renderTab()
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(8)

    const filter = screen.getByRole('searchbox', { name: 'Filter my foods' })
    await userEvent.type(filter, 'hum')
    expect(await screen.findByText('Home-made hummus')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('hum', 100, 'custom')
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(1)

    await userEvent.type(filter, 'zz')
    expect(await screen.findByText('None of your foods match “humzz”.')).toBeInTheDocument()
    expect(screen.queryByText('No foods of your own yet.')).not.toBeInTheDocument()

    // The box stays while the whole list is on its way back.
    await userEvent.clear(filter)
    expect(screen.getByRole('searchbox', { name: 'Filter my foods' })).toBeInTheDocument()
    await waitFor(async () => expect(within(await list()).getAllByRole('listitem')).toHaveLength(8))
  })

  it('has no filter box for a short list', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus, soup])
    renderTab()
    await list()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('takes the filter off after a new food is saved, so the food is in the list', async () => {
    const eight = Array.from({ length: 8 }, (_, index) => makeCustomFood({ id: 20 + index, name: `Food ${index + 1}` }))
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockImplementation(async (query = '') => (query ? [hummus] : [...eight, soup]))
    vi.spyOn(nutritionApi, 'createFood').mockResolvedValue(soup)
    renderTab()
    await list()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter my foods' }), 'hum')
    await screen.findByText('Home-made hummus')

    await userEvent.click(screen.getByRole('button', { name: 'New food' }))
    const dialog = screen.getByRole('dialog', { name: 'New food' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lentil soup')
    await userEvent.type(within(dialog).getByLabelText('Calories (kcal)'), '80')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save food' }))

    expect(await screen.findByText('Lentil soup')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Filter my foods' })).toHaveValue('')
    expect(search).toHaveBeenLastCalledWith('', 100, 'custom')
  })

  it('shows the API message when the list cannot be loaded, and loads it on Try again', async () => {
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockRejectedValueOnce(new ApiError(500, 'Database is down'))
      .mockResolvedValueOnce([hummus])
    renderTab()

    expect(await screen.findByRole('alert')).toHaveTextContent('Database is down')
    expect(screen.queryByText('No foods of your own yet.')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(within(await list()).getByText('Home-made hummus')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(search).toHaveBeenCalledTimes(2)
  })
})
