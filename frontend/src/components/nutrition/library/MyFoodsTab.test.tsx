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

/** A promise the test settles when it chooses, for a request that is still in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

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

  it('names the buttons of two foods with the same name by their brand, and the delete question too', async () => {
    const alpha = makeCustomFood({ id: 21, name: 'Greek yogurt', brand: 'Alpha' })
    const beta = makeCustomFood({ id: 22, name: 'Greek yogurt', brand: 'Beta' })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([alpha, beta])
    renderTab()

    expect(within(await list()).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Log Greek yogurt, Alpha',
      'Edit Greek yogurt, Alpha',
      'Delete Greek yogurt, Alpha',
      'Log Greek yogurt, Beta',
      'Edit Greek yogurt, Beta',
      'Delete Greek yogurt, Beta',
    ])

    await userEvent.click(screen.getByRole('button', { name: 'Delete Greek yogurt, Beta' }))
    expect(screen.getByRole('dialog', { name: 'Delete food?' })).toHaveTextContent('Delete Greek yogurt, Beta?')
  })

  it('tells two foods with the same name and brand apart by their row, in their buttons and in the delete question', async () => {
    const full = makeCustomFood({ id: 21, name: 'Greek yogurt', brand: null, per_100: makeNutrients({ energy_kcal: 97 }) })
    const light = makeCustomFood({ id: 22, name: 'Greek yogurt', brand: null, per_100: makeNutrients({ energy_kcal: 59 }) })
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([full, soup, light]).mockResolvedValueOnce([full, soup])
    const remove = vi.spyOn(nutritionApi, 'deleteFood').mockResolvedValue(undefined)
    renderTab()

    const labels = () =>
      within(screen.getByRole('list', { name: 'My foods' }))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    await list()
    expect(labels()).toEqual([
      'Log Greek yogurt, row 1',
      'Edit Greek yogurt, row 1',
      'Delete Greek yogurt, row 1',
      // The soup has its name to itself: it is called what it always was.
      'Log Lentil soup',
      'Edit Lentil soup',
      'Delete Lentil soup',
      'Log Greek yogurt, row 3',
      'Edit Greek yogurt, row 3',
      'Delete Greek yogurt, row 3',
    ])

    // The question says which of the two it is about, and the one that goes is that one.
    await userEvent.click(screen.getByRole('button', { name: 'Delete Greek yogurt, row 3' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete food?' })
    expect(dialog).toHaveTextContent(
      'Delete Greek yogurt? 2 foods in the list go by this name. This is number 2 of them: row 3, 59 kcal per 100 g. ' +
        'It leaves your foods and the search. Diary entries you already logged with it are kept.',
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(remove).toHaveBeenCalledExactlyOnceWith(22)

    // One Greek yogurt is left: it goes by its name alone again, and so does the question about it.
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2))
    const plain = ['Log Greek yogurt', 'Edit Greek yogurt', 'Delete Greek yogurt', 'Log Lentil soup', 'Edit Lentil soup', 'Delete Lentil soup']
    await waitFor(() => expect(labels()).toEqual(plain))
    await userEvent.click(screen.getByRole('button', { name: 'Delete Greek yogurt' }))
    expect(screen.getByRole('dialog', { name: 'Delete food?' })).toHaveTextContent(
      'Delete Greek yogurt? It leaves your foods and the search. Diary entries you already logged with it are kept.',
    )
  })

  it('says which of two foods with the same name and the same brand the delete question is about', async () => {
    const alpha = { name: 'Greek yogurt', brand: 'Alpha', per_100: makeNutrients({ energy_kcal: 61 }) }
    const first = makeCustomFood({ id: 21, ...alpha, basis: 'ml' })
    const second = makeCustomFood({ id: 22, ...alpha })
    const other = makeCustomFood({ id: 23, name: 'Greek yogurt', brand: 'Beta' })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([first, other, second])
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Greek yogurt, Alpha, row 1' }))
    expect(screen.getByRole('dialog', { name: 'Delete food?' })).toHaveTextContent(
      'Delete Greek yogurt, Alpha? 2 foods in the list go by this name. This is number 1 of them: row 1, 61 kcal per 100 ml. It leaves your foods',
    )
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    // The one by Beta is the only one called that: nothing is added to its name or to its question.
    await userEvent.click(screen.getByRole('button', { name: 'Delete Greek yogurt, Beta' }))
    expect(screen.getByRole('dialog', { name: 'Delete food?' })).toHaveTextContent(
      'Delete Greek yogurt, Beta? It leaves your foods and the search.',
    )
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    await userEvent.click(screen.getByRole('button', { name: 'Edit Greek yogurt, Alpha, row 3' }))
    expect(within(screen.getByRole('dialog', { name: 'Edit food' })).getByLabelText('Calories (kcal)')).toHaveValue('61')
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

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Home-made hummus, Deli corner' }))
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

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
    let dialog = screen.getByRole('dialog', { name: 'Delete food?' })
    expect(dialog).toHaveTextContent('Delete Home-made hummus, Deli corner?')
    expect(dialog).toHaveTextContent('Diary entries you already logged with it are kept.')
    expect(remove).not.toHaveBeenCalled()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()
    expect(screen.getByText('Home-made hummus')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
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

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // The new list has not arrived yet: the old one is still there, not replaced by "Loading…".
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()

    await act(async () => finish([soup]))
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
  })

  it('shows a changed food at once, so that a second edit starts from what was saved', async () => {
    const renamed = { ...hummus, name: 'Hummus' }
    const reloaded = deferred<Food[]>()
    // Every list after the first is held back: the one asked for after each of the two saves.
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus, soup]).mockReturnValue(reloaded.promise)
    const update = vi.spyOn(nutritionApi, 'updateFood').mockResolvedValue(renamed)
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Home-made hummus, Deli corner' }))
    let dialog = screen.getByRole('dialog', { name: 'Edit food' })
    await userEvent.clear(within(dialog).getByLabelText('Name'))
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Hummus')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // The list is still on its way back: the row already shows the food as it was saved.
    const [first] = within(await list()).getAllByRole('listitem')
    expect(within(first).getByText('Hummus')).toBeInTheDocument()
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()

    // Editing it again in the meantime starts from the saved food, and so does not undo the first change.
    await userEvent.click(within(first).getByRole('button', { name: 'Edit Hummus, Deli corner' }))
    dialog = screen.getByRole('dialog', { name: 'Edit food' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Hummus')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(update).toHaveBeenLastCalledWith(12, expect.objectContaining({ name: 'Hummus' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await act(async () => reloaded.resolve([renamed, soup]))
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(2)
  })

  it('drops a deleted food at once, without waiting for the list', async () => {
    const reloaded = deferred<Food[]>()
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([hummus, soup]).mockReturnValueOnce(reloaded.promise)
    vi.spyOn(nutritionApi, 'deleteFood').mockResolvedValue(undefined)
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // The list has not come back yet: the deleted row, with its Log, Edit and Delete buttons, is already gone.
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(1)

    await act(async () => reloaded.resolve([soup]))
    expect(screen.getByText('Lentil soup')).toBeInTheDocument()
  })

  it('works with the keyboard: the focus goes into the sheet, stays there, and comes back when Escape closes it', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus, soup])
    const update = vi.spyOn(nutritionApi, 'updateFood')
    renderTab()

    const edit = await screen.findByRole('button', { name: 'Edit Home-made hummus, Deli corner' })
    edit.focus()
    await userEvent.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: 'Edit food' })
    expect(dialog.contains(document.activeElement)).toBe(true)

    // Backwards from the start of the sheet comes its last button, not a button of the list behind it,
    // and forwards from the last one comes the first.
    await userEvent.tab({ shift: true })
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toHaveFocus()
    await userEvent.tab()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(edit).toHaveFocus()
    expect(update).not.toHaveBeenCalled()
  })

  it('shows why a delete failed and keeps the food', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([hummus])
    vi.spyOn(nutritionApi, 'deleteFood').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderTab()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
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

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Home-made hummus, Deli corner' }))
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

    // The box stays while the whole list is on its way back: the same box, with the cursor still in it.
    const whole = deferred<Food[]>()
    search.mockReturnValueOnce(whole.promise)
    await userEvent.clear(filter)
    expect(search).toHaveBeenLastCalledWith('', 100, 'custom')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(filter).toBeInTheDocument()
    expect(filter).toHaveFocus()

    await act(async () => whole.resolve(eight))
    expect(within(await list()).getAllByRole('listitem')).toHaveLength(8)
    expect(filter).toBeInTheDocument()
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
