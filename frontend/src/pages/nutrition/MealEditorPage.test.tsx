import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { FROM_LIBRARY } from '../../components/nutrition/library/editorNav'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import { makeFood, makeNutrients, makePortionItem, makeSavedMeal } from '../../test/nutritionFixtures'
import type { SavedMeal } from '../../types/nutrition'
import MealEditorPage from './MealEditorPage'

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

function Where() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname + location.search}</p>
}

/** The editor with Home before it in history, a stand-in for the library and one for the phone's Back button. */
function renderEditor(path: string, state?: unknown) {
  function BackButton() {
    const navigate = useNavigate()
    return (
      <>
        <button onClick={() => navigate(-1)}>Phone back</button>
        <button onClick={() => navigate(1)}>Phone forward</button>
      </>
    )
  }
  const entries = state ? ['/home', '/nutrition/library?tab=meals', { pathname: path, state }] : ['/home', path]
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <BackButton />
      <Routes>
        <Route path="/home" element={<h1>Home</h1>} />
        <Route
          path="/nutrition/library"
          element={
            <>
              <h1>Food library</h1>
              <Where />
            </>
          }
        />
        <Route path="/nutrition/meals/new" element={<MealEditorPage />} />
        <Route path="/nutrition/meals/:mealId" element={<MealEditorPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** Open the picker, choose a food from the search results and return the sheet on its portion step. */
async function pickFood(name: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Add food' }))
  const dialog = screen.getByRole('dialog', { name: 'Add food' })
  await userEvent.click(await within(dialog).findByText(name))
  return dialog
}

const total = () => within(screen.getByRole('group', { name: 'Meal total' }))

describe('New meal', () => {
  it('builds a meal from picked foods, shows its totals and saves it with the full body', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi.spyOn(nutritionApi, 'createSavedMeal').mockResolvedValue(makeSavedMeal())
    renderEditor('/nutrition/meals/new')

    expect(screen.getByRole('heading', { name: 'New meal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete meal' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Name'), ' Usual breakfast ')

    const dialog = await pickFood('Granola')
    expect(within(dialog).queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: '1.5×' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))
    const milkDialog = await pickFood('Milk')
    const quantity = within(milkDialog).getByLabelText('Quantity (ml)')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '200')
    await userEvent.click(within(milkDialog).getByRole('button', { name: 'Add to meal' }))

    const list = within(screen.getByRole('region', { name: 'Items' }))
    expect(list.getAllByRole('listitem')).toHaveLength(2)
    expect(list.getByText('1.5 servings (67.5 g) · 304 kcal · Crunchy Co')).toBeInTheDocument()
    // Granola 67.5 g: 303.75 kcal, 6.75 P, 40.5 C, 12.15 F, 13.5 sugar. Milk 200 ml: 92 kcal, 7 P, 9.6 C, 3.6 F.
    expect(total().getByText('395.8')).toBeInTheDocument()
    expect(total().getByText('13.8 g')).toBeInTheDocument()
    expect(total().getByText('50.1 g')).toBeInTheDocument()
    expect(total().getByText('15.8 g')).toBeInTheDocument()
    expect(total().getByText('13.5 g')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(create).toHaveBeenCalledWith({
      name: 'Usual breakfast',
      items: [
        { food_id: 7, quantity: 1.5, unit: 'serving' },
        { food_id: 8, quantity: 200, unit: 'ml' },
      ],
    })
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=meals')
    // The list took the editor's place in history, so Back does not reopen the form.
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('says next to Save what stops the save, and moves the focus to the first thing that is wrong', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    const create = vi.spyOn(nutritionApi, 'createSavedMeal').mockResolvedValue(makeSavedMeal())
    renderEditor('/nutrition/meals/new')
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    const summary = () => screen.getByText(/^Not saved\./)
    const name = screen.getByLabelText('Name')

    await save()
    expect(summary()).toHaveAttribute('role', 'alert')
    expect(summary()).toHaveTextContent('Not saved. Check: name, items.')
    expect(name).toHaveFocus()
    expect(name).toHaveAccessibleDescription('Enter a name.')

    await userEvent.type(name, 'Snack')
    await save()
    expect(summary()).toHaveTextContent('Not saved. Check: items.')
    const list = screen.getByRole('region', { name: 'Items' })
    expect(list).toHaveFocus()
    expect(list).toHaveAccessibleDescription('Add at least one food.')
    expect(create).not.toHaveBeenCalled()

    // Putting the list right takes its message and the summary away again.
    const dialog = await pickFood('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await save()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('asks for a name and at least one food before saving', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    const create = vi.spyOn(nutritionApi, 'createSavedMeal').mockResolvedValue(makeSavedMeal())
    renderEditor('/nutrition/meals/new')

    await userEvent.type(screen.getByLabelText('Name'), '   ')
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    expect(screen.getByText('Add at least one food.')).toHaveAttribute('role', 'alert')
    expect(create).not.toHaveBeenCalled()

    const dialog = await pickFood('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))
    expect(screen.queryByText('Add at least one food.')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Name'), 'Snack')
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(create).toHaveBeenCalledWith({ name: 'Snack', items: [{ food_id: 7, quantity: 1, unit: 'serving' }] })
  })

  it('shows the API’s message when the save is rejected, and saves once while a save is running', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    const pending = deferred<SavedMeal>()
    const create = vi
      .spyOn(nutritionApi, 'createSavedMeal')
      .mockRejectedValueOnce(new ApiError(422, 'Granola cannot be logged in servings.'))
      .mockReturnValueOnce(pending.promise)
    renderEditor('/nutrition/meals/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Snack')
    const dialog = await pickFood('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Granola cannot be logged in servings.')
    expect(screen.queryByTestId('location')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    const button = screen.getByRole('button', { name: 'Saving…' })
    expect(button).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(button)
    expect(create).toHaveBeenCalledTimes(2)

    await act(async () => pending.resolve(makeSavedMeal()))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=meals')
  })
})

describe('An unsaved meal', () => {
  const back = () => userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
  const forward = () => userEvent.click(screen.getByRole('button', { name: 'Phone forward' }))
  const savedMeal = makeSavedMeal({ items: [makePortionItem(), milkItem] })

  it('is still there when the user leaves a new meal and comes back, and is gone once it is saved', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi.spyOn(nutritionApi, 'createSavedMeal').mockResolvedValue(makeSavedMeal())
    renderEditor('/nutrition/meals/new', FROM_LIBRARY)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Name'), 'Usual breakfast')
    const dialog = await pickFood('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))

    await back()
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    await forward()

    expect(screen.getByRole('status')).toHaveTextContent('This is the meal you had not saved yet.')
    expect(screen.getByLabelText('Name')).toHaveValue('Usual breakfast')
    expect(screen.getByText('1 serving (45 g) · 203 kcal · Crunchy Co')).toBeInTheDocument()
    expect(total().getByText('202.5')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(create).toHaveBeenCalledWith({ name: 'Usual breakfast', items: [{ food_id: 7, quantity: 1, unit: 'serving' }] })
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
    await forward()
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('keeps changes to a saved meal across a reload, and gives the saved meal back when they are discarded', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    const first = renderEditor('/nutrition/meals/4')
    const name = await screen.findByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Big breakfast')
    await userEvent.click(screen.getByRole('button', { name: 'Remove Milk' }))
    first.unmount()

    renderEditor('/nutrition/meals/4')
    expect(await screen.findByLabelText('Name')).toHaveValue('Big breakfast')
    expect(screen.getByRole('status')).toHaveTextContent('Your changes to this meal were not saved yet. They are back.')
    expect(within(screen.getByRole('region', { name: 'Items' })).getAllByRole('listitem')).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Usual breakfast')
    expect(within(screen.getByRole('region', { name: 'Items' })).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  it('still knows which food was deleted when the changes come back after a reload', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [deleted(), milkItem] }))
    const first = renderEditor('/nutrition/meals/4')
    await userEvent.type(await screen.findByLabelText('Name'), ' deluxe')
    first.unmount()

    renderEditor('/nutrition/meals/4')
    expect(await screen.findByLabelText('Name')).toHaveValue('Usual breakfast deluxe')
    expect(screen.getByRole('status')).toHaveTextContent('Your changes to this meal were not saved yet. They are back.')
    const [row] = within(screen.getByRole('region', { name: 'Items' })).getAllByRole('listitem')
    expect(within(row).getByText('This food was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(total().getByText('92')).toBeInTheDocument()
  })

  it('is gone once the meal is deleted', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    vi.spyOn(nutritionApi, 'deleteSavedMeal').mockResolvedValue(undefined)
    renderEditor('/nutrition/meals/4', FROM_LIBRARY)

    await userEvent.type(await screen.findByLabelText('Name'), ' deluxe')
    expect(sessionStorage).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Delete meal' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete meal?' })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })
})

describe('Edit meal', () => {
  const savedMeal = makeSavedMeal({ items: [makePortionItem(), milkItem] })

  it('shows Loading… until the meal arrives, then the meal', async () => {
    const pending = deferred<SavedMeal>()
    const load = vi.spyOn(nutritionApi, 'savedMeal').mockReturnValue(pending.promise)
    renderEditor('/nutrition/meals/4')

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    expect(load).toHaveBeenCalledWith(4)

    await act(async () => pending.resolve(savedMeal))
    expect(screen.getByRole('heading', { name: 'Edit meal' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Usual breakfast')
    const list = within(screen.getByRole('region', { name: 'Items' }))
    expect(list.getByText('100 g · 450 kcal · Crunchy Co')).toBeInTheDocument()
    expect(list.getByText('200 ml · 92 kcal')).toBeInTheDocument()
    expect(total().getByText('542')).toBeInTheDocument()
  })

  it('changes a portion, removes an item and saves the whole list again', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    const update = vi.spyOn(nutritionApi, 'updateSavedMeal').mockResolvedValue(savedMeal)
    const create = vi.spyOn(nutritionApi, 'createSavedMeal')
    renderEditor('/nutrition/meals/4', FROM_LIBRARY)

    await userEvent.click(await screen.findByRole('button', { name: 'Change the portion of Milk' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Milk' })
    expect(within(dialog).getByLabelText('Quantity (ml)')).toHaveValue('200')
    await userEvent.click(within(dialog).getByRole('button', { name: '250 ml' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    expect(screen.getByText('250 ml · 115 kcal')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Remove Granola' }))
    expect(total().getByText('115')).toBeInTheDocument()
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Glass of milk')
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))

    expect(update).toHaveBeenCalledWith(4, { name: 'Glass of milk', items: [{ food_id: 8, quantity: 250, unit: 'ml' }] })
    expect(create).not.toHaveBeenCalled()
    // Opened from the list, saving steps back to it, so one Back then leaves the library.
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=meals')
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('flags an item whose food was deleted, leaves it out of the total and keeps it unless it is removed', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [deleted(), milkItem] }))
    const update = vi.spyOn(nutritionApi, 'updateSavedMeal').mockResolvedValue(savedMeal)
    renderEditor('/nutrition/meals/4')

    const list = within(await screen.findByRole('region', { name: 'Items' }))
    const [first, second] = list.getAllByRole('listitem')
    expect(within(first).getByText('This food was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(within(first).queryByText(/kcal/)).not.toBeInTheDocument()
    expect(within(second).queryByText(/This food/)).not.toBeInTheDocument()
    // Only the milk counts, as when the meal is logged.
    expect(total().getByText('92')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(update).toHaveBeenLastCalledWith(4, {
      name: 'Usual breakfast',
      items: [
        { food_id: 7, quantity: 100, unit: 'g' },
        { food_id: 8, quantity: 200, unit: 'ml' },
      ],
    })
  })

  it('says what is wrong with an item that no longer fits its food, and saves once it is fixed', async () => {
    const noServing = unavailable({ food: makeFood({ serving_size: null, serving_label: null }), quantity: 2, unit: 'serving' })
    const noCalories = unavailable({
      id: 3,
      food: makeFood({ id: 9, name: 'Mystery powder', brand: null, complete: false, per_100: makeNutrients({ protein_g: 80 }) }),
    })
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [noServing, noCalories] }))
    // Both foods still exist, and say so themselves: the editor does not ask for them to find out.
    const ask = vi.spyOn(nutritionApi, 'food').mockRejectedValue(new ApiError(404, 'Food not found'))
    const update = vi.spyOn(nutritionApi, 'updateSavedMeal').mockResolvedValue(savedMeal)
    renderEditor('/nutrition/meals/4')

    expect(await screen.findByText('This food no longer has a serving size. Change the portion.')).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
    expect(screen.getByText('This food has no calories. Remove it to save.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change the portion of Mystery powder' })).not.toBeInTheDocument()
    expect(total().getByText('–')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(screen.getByText('Change or remove the marked items before saving.')).toHaveAttribute('role', 'alert')
    expect(update).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Remove Mystery powder' }))
    await userEvent.click(screen.getByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    await userEvent.click(within(dialog).getByRole('button', { name: '50 g' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    // Fixed, so it is no longer flagged and counts again: 450 * 50 / 100.
    expect(screen.queryByText(/no longer has a serving size/)).not.toBeInTheDocument()
    expect(total().getByText('225')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(update).toHaveBeenCalledWith(4, { name: 'Usual breakfast', items: [{ food_id: 7, quantity: 50, unit: 'g' }] })
  })

  it('treats a deleted food whose portion no longer fits as deleted, not as something to fix', async () => {
    // Its serving size was taken away, and then the food was deleted. The food the item comes with says that it was.
    const lostServing = deleted({ serving_size: null, serving_label: null }, { quantity: 1, unit: 'serving' })
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [lostServing, milkItem] }))
    // Asking for the food would not tell: the editor does not ask.
    const ask = vi.spyOn(nutritionApi, 'food').mockRejectedValue(new ApiError(500, 'Server exploded'))
    const update = vi.spyOn(nutritionApi, 'updateSavedMeal').mockResolvedValue(savedMeal)
    renderEditor('/nutrition/meals/4')

    const list = within(await screen.findByRole('region', { name: 'Items' }))
    const [first] = list.getAllByRole('listitem')
    expect(within(first).getByText('This food was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(screen.queryByText(/no longer has a serving size/)).not.toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
    expect(total().getByText('92')).toBeInTheDocument()

    // Giving it a portion that fits does not make it count: it would still be skipped when the meal is logged.
    await userEvent.click(within(first).getByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    await userEvent.click(within(dialog).getByRole('button', { name: '50 g' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    expect(within(first).getByText('This food was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(within(first).queryByText(/kcal/)).not.toBeInTheDocument()
    expect(total().getByText('92')).toBeInTheDocument()

    // The API keeps a deleted food that the meal already has, so it does not hold the save up.
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(screen.queryByText('Change or remove the marked items before saving.')).not.toBeInTheDocument()
    expect(update).toHaveBeenCalledWith(4, {
      name: 'Usual breakfast',
      items: [
        { food_id: 7, quantity: 50, unit: 'g' },
        { food_id: 8, quantity: 200, unit: 'ml' },
      ],
    })
  })

  it('tells a deleted food, a deleted recipe and a food that is gone apart, and only the last one holds the save up', async () => {
    const recipe = deleted({ id: 30, source: 'recipe', name: 'Overnight oats', brand: null, recipe_id: 3 }, { id: 4 })
    const gone = unavailable({ id: 5, food: null, food_id: null, food_name: 'Old cereal', brand: null })
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [deleted(), recipe, milkItem, gone] }))
    const ask = vi.spyOn(nutritionApi, 'food').mockRejectedValue(new ApiError(404, 'Food not found'))
    const update = vi.spyOn(nutritionApi, 'updateSavedMeal').mockResolvedValue(savedMeal)
    renderEditor('/nutrition/meals/4')

    expect(await screen.findByText('This food was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(screen.getByText('This recipe was deleted. It is skipped when the meal is logged.')).toBeInTheDocument()
    expect(screen.getByText('This food no longer exists. Remove it to save.')).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
    expect(total().getByText('92')).toBeInTheDocument()

    // A food that is gone cannot be sent, so it has to be taken off; the deleted ones may stay.
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(screen.getByText('Change or remove the marked items before saving.')).toHaveAttribute('role', 'alert')
    expect(update).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Remove Old cereal' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))
    expect(update).toHaveBeenCalledWith(4, {
      name: 'Usual breakfast',
      items: [
        { food_id: 7, quantity: 100, unit: 'g' },
        { food_id: 30, quantity: 100, unit: 'g' },
        { food_id: 8, quantity: 200, unit: 'ml' },
      ],
    })
  })

  it('does not call a food deleted that says it still exists, whatever the reason it cannot be logged', async () => {
    // The API will not log this item, and its food shows no reason: a hundredth of a 0.4 g serving is too small to store.
    const tooSmall = unavailable({ food: makeFood({ serving_size: 0.4 }), quantity: 0.01, unit: 'serving' })
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ items: [tooSmall, milkItem] }))
    renderEditor('/nutrition/meals/4')

    const list = within(await screen.findByRole('region', { name: 'Items' }))
    expect(list.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText(/was deleted/)).not.toBeInTheDocument()
    expect(screen.queryByText(/skipped when the meal is logged/)).not.toBeInTheDocument()
  })

  it('deletes the meal only after the confirm step', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    const remove = vi.spyOn(nutritionApi, 'deleteSavedMeal').mockResolvedValue(undefined)
    renderEditor('/nutrition/meals/4')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete meal' }))
    let dialog = screen.getByRole('dialog', { name: 'Delete meal?' })
    expect(within(dialog).getByText('Delete Usual breakfast? Diary entries you already logged from it are kept.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Delete meal' }))
    dialog = screen.getByRole('dialog', { name: 'Delete meal?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(remove).toHaveBeenCalledWith(4)
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=meals')
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('cuts a very long name in the delete question, so that it fits a narrow sheet', async () => {
    const long = 'post_workout_protein_shake_with_banana_and_oats_'.repeat(4)
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(makeSavedMeal({ name: long }))
    renderEditor('/nutrition/meals/4')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete meal' }))
    const question = within(screen.getByRole('dialog', { name: 'Delete meal?' })).getByText(/^Delete post/)
    expect(question.textContent).not.toContain(long)
    expect(question.textContent).toMatch(/^Delete post_workout_protein_sha\u200bke_.*…\? Diary entries/)
  })

  it('shows why a delete failed and stays on the meal', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    vi.spyOn(nutritionApi, 'deleteSavedMeal').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderEditor('/nutrition/meals/4')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete meal' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete meal?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.getByLabelText('Name')).toHaveValue('Usual breakfast')
  })

  it('shows the API’s message when an update is rejected', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(savedMeal)
    vi.spyOn(nutritionApi, 'updateSavedMeal').mockRejectedValue(new ApiError(404, 'Food not found'))
    renderEditor('/nutrition/meals/4')

    await userEvent.click(await screen.findByRole('button', { name: 'Save meal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Food not found')
    expect(screen.getByRole('button', { name: 'Save meal' })).toBeEnabled()
  })

  it('says so when the meal does not exist', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockRejectedValue(new ApiError(404, 'Saved meal not found'))
    renderEditor('/nutrition/meals/99')

    expect(await screen.findByRole('status')).toHaveTextContent('This meal was not found. It may have been deleted.')
    expect(screen.queryByRole('button', { name: 'Save meal' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Go to your saved meals' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=meals')
  })

  it('treats an address that is not a meal number as not found, without asking the API', async () => {
    const load = vi.spyOn(nutritionApi, 'savedMeal')
    renderEditor('/nutrition/meals/lunch')
    expect(await screen.findByRole('status')).toHaveTextContent('This meal was not found.')
    expect(load).not.toHaveBeenCalled()
  })

  it('shows the error when the meal cannot be loaded', async () => {
    vi.spyOn(nutritionApi, 'savedMeal').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderEditor('/nutrition/meals/4')
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.queryByRole('button', { name: 'Save meal' })).not.toBeInTheDocument()
  })
})
