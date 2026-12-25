import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { FROM_LIBRARY } from '../../components/nutrition/library/editorNav'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import { makeFood, makeNutrients, makePortionItem, makeRecipe } from '../../test/nutritionFixtures'
import type { Recipe } from '../../types/nutrition'
import RecipeEditorPage from './RecipeEditorPage'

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
  const entries = state ? ['/home', '/nutrition/library?tab=recipes', { pathname: path, state }] : ['/home', path]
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
        <Route path="/nutrition/recipes/new" element={<RecipeEditorPage />} />
        <Route path="/nutrition/recipes/:recipeId" element={<RecipeEditorPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** Open the picker, choose a food from the search results and return the sheet on its portion step. */
async function pickIngredient(name: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Add ingredient' }))
  const dialog = screen.getByRole('dialog', { name: 'Add ingredient' })
  await userEvent.click(await within(dialog).findByText(name))
  return dialog
}

async function addGranolaAndMilk() {
  const first = await pickIngredient('Granola')
  await userEvent.click(within(first).getByRole('button', { name: '1.5×' }))
  await userEvent.click(within(first).getByRole('button', { name: 'Add to recipe' }))
  const second = await pickIngredient('Milk')
  const quantity = within(second).getByLabelText('Quantity (ml)')
  await userEvent.clear(quantity)
  await userEvent.type(quantity, '200')
  await userEvent.click(within(second).getByRole('button', { name: 'Add to recipe' }))
}

const whole = () => within(screen.getByRole('group', { name: 'Whole recipe' }))
const perServing = () => within(screen.getByRole('group', { name: 'Per serving' }))

describe('New recipe', () => {
  it('builds a recipe from picked foods, previews it and saves it with the full body', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(makeRecipe())
    renderEditor('/nutrition/recipes/new')

    expect(screen.getByRole('heading', { name: 'New recipe' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete recipe' })).not.toBeInTheDocument()
    expect(screen.getByText(/Weigh the finished dish for exact values/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Name'), '  Morning oats ')
    const servings = screen.getByLabelText('Servings')
    await userEvent.clear(servings)
    await userEvent.type(servings, '4')

    const dialog = await pickIngredient('Granola')
    expect(search).toHaveBeenCalled()
    expect(within(dialog).queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument()
    // 1 serving of 45 g by default, then 1.5 servings = 67.5 g: 450 * 67.5 / 100.
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('202.5')
    await userEvent.click(within(dialog).getByRole('button', { name: '1.5×' }))
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('303.8')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const milkDialog = await pickIngredient('Milk')
    const quantity = within(milkDialog).getByLabelText('Quantity (ml)')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '200')
    await userEvent.click(within(milkDialog).getByRole('button', { name: 'Add to recipe' }))

    const list = within(screen.getByRole('region', { name: 'Ingredients' }))
    expect(list.getAllByRole('listitem')).toHaveLength(2)
    expect(list.getByText('1.5 servings (67.5 g) · 304 kcal · Crunchy Co')).toBeInTheDocument()
    expect(list.getByText('200 ml · 92 kcal')).toBeInTheDocument()

    // Granola 67.5 g: 303.75 kcal, 6.75 P, 40.5 C, 12.15 F, 13.5 sugar. Milk 200 ml: 92 kcal, 7 P, 9.6 C, 3.6 F.
    expect(whole().getByText('395.8')).toBeInTheDocument()
    expect(whole().getByText('13.8 g')).toBeInTheDocument()
    expect(whole().getByText('50.1 g')).toBeInTheDocument()
    expect(whole().getByText('15.8 g')).toBeInTheDocument()
    expect(whole().getByText('13.5 g')).toBeInTheDocument() // sugar: only the granola has it
    expect(whole().queryByText('Fiber')).not.toBeInTheDocument()
    expect(whole().getByText('267.5 g in total')).toBeInTheDocument()
    // A quarter of each: 98.94 kcal, 3.44 P, 12.53 C, 3.94 F, 3.38 sugar; 66.88 g.
    expect(perServing().getByText('98.9')).toBeInTheDocument()
    expect(perServing().getByText('12.5 g')).toBeInTheDocument()
    expect(perServing().getByText('3.9 g')).toBeInTheDocument()
    expect(perServing().getAllByText('3.4 g')).toHaveLength(2) // protein and sugar
    expect(perServing().getByText('1 serving is 66.9 g')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Notes (optional)'), 'Soak overnight.')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(create).toHaveBeenCalledWith({
      name: 'Morning oats',
      servings: 4,
      cooked_weight: null,
      notes: 'Soak overnight.',
      ingredients: [
        { food_id: 7, quantity: 1.5, unit: 'serving' },
        { food_id: 8, quantity: 200, unit: 'ml' },
      ],
    })
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
    // The list took the editor's place in history, so Back does not reopen the form.
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('previews the serving weight from the cooked weight and sends it', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(makeRecipe())
    renderEditor('/nutrition/recipes/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Porridge')
    await addGranolaAndMilk()

    // One serving by default: a serving is the whole recipe.
    expect(perServing().getByText('395.8')).toBeInTheDocument()
    expect(perServing().getByText('1 serving is 267.5 g')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Cooked weight (g, optional)'), '230')
    await userEvent.clear(screen.getByLabelText('Servings'))
    await userEvent.type(screen.getByLabelText('Servings'), '2.5')
    expect(whole().getByText('230 g in total')).toBeInTheDocument()
    expect(whole().getByText('395.8')).toBeInTheDocument() // the weight does not change what is in the dish
    expect(perServing().getByText('158.3')).toBeInTheDocument() // 395.75 / 2.5
    expect(perServing().getByText('1 serving is 92 g')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ servings: 2.5, cooked_weight: 230, notes: null }))
  })

  it('leaves a nutrient no ingredient has empty instead of showing 0', async () => {
    const juice = makeFood({
      id: 9,
      name: 'Apple juice',
      brand: null,
      basis: 'ml',
      serving_size: null,
      per_100: makeNutrients({ energy_kcal: 45, carbs_g: 10.4 }),
    })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([juice])
    renderEditor('/nutrition/recipes/new')

    // Before anything is added there is nothing to show.
    expect(whole().getAllByText('– g')).toHaveLength(3)
    const dialog = await pickIngredient('Apple juice')
    await userEvent.click(within(dialog).getByRole('button', { name: '250 ml' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))

    expect(whole().getByText('112.5')).toBeInTheDocument()
    expect(whole().getByText('26 g')).toBeInTheDocument()
    expect(whole().getAllByText('– g')).toHaveLength(2) // protein and fat
    expect(perServing().getAllByText('– g')).toHaveLength(2)
  })

  it('says next to Save what stops the save, and moves the focus to the first thing that is wrong', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(makeRecipe())
    renderEditor('/nutrition/recipes/new')
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    const summary = () => screen.getByText(/^Not saved\./)
    const name = screen.getByLabelText('Name')
    const servings = screen.getByLabelText('Servings')
    const cooked = screen.getByLabelText('Cooked weight (g, optional)')

    await userEvent.clear(servings)
    await userEvent.type(cooked, 'heavy')
    await save()
    // The fields are above the Save button, off the screen on a phone: the summary beside the button is announced.
    expect(summary()).toHaveAttribute('role', 'alert')
    expect(summary()).toHaveTextContent('Not saved. Check: name, servings, cooked weight, ingredients.')
    expect(name).toHaveFocus()
    expect(name).toHaveAccessibleDescription('Enter a name.')

    await userEvent.type(name, 'Morning oats')
    await save()
    expect(summary()).toHaveTextContent('Not saved. Check: servings, cooked weight, ingredients.')
    expect(servings).toHaveFocus()

    await userEvent.type(servings, '2')
    await save()
    expect(cooked).toHaveFocus()
    expect(cooked).toHaveAccessibleDescription(/Weigh the finished dish.*Enter a weight above 0 g/)

    await userEvent.clear(cooked)
    await save()
    expect(summary()).toHaveTextContent('Not saved. Check: ingredients.')
    const list = screen.getByRole('region', { name: 'Ingredients' })
    expect(list).toHaveFocus()
    expect(list).toHaveAccessibleDescription('Add at least one ingredient.')
    expect(create).not.toHaveBeenCalled()

    // Putting the list right takes its message and the summary away again.
    const dialog = await pickIngredient('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await save()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('asks for a name, servings above zero and at least one ingredient before saving', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(makeRecipe())
    renderEditor('/nutrition/recipes/new')

    const servings = screen.getByLabelText('Servings')
    await userEvent.clear(servings)
    await userEvent.type(servings, '0')
    await userEvent.type(screen.getByLabelText('Cooked weight (g, optional)'), 'heavy')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    expect(screen.getByText(/Enter how many servings the recipe makes/)).toBeInTheDocument()
    expect(screen.getByText(/Enter a weight above 0 g/)).toBeInTheDocument()
    expect(screen.getByText('Add at least one ingredient.')).toHaveAttribute('role', 'alert')
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
    expect(servings).toHaveAttribute('aria-invalid', 'true')
    expect(create).not.toHaveBeenCalled()
    // Without a valid number of servings there is nothing to show per serving.
    expect(perServing().getByText('–')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Name'), 'Granola bowl')
    await userEvent.clear(servings)
    await userEvent.type(servings, '-2')
    await userEvent.clear(screen.getByLabelText('Cooked weight (g, optional)'))
    const dialog = await pickIngredient('Granola')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))
    expect(screen.queryByText('Add at least one ingredient.')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(screen.getByText(/Enter how many servings the recipe makes/)).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()

    await userEvent.clear(servings)
    await userEvent.type(servings, '2')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(create).toHaveBeenCalledWith({
      name: 'Granola bowl',
      servings: 2,
      cooked_weight: null,
      notes: null,
      ingredients: [{ food_id: 7, quantity: 1, unit: 'serving' }],
    })
  })

  it('does not accept a portion that is not above zero', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola])
    renderEditor('/nutrition/recipes/new')

    const dialog = await pickIngredient('Granola')
    const quantity = within(dialog).getByLabelText('Quantity (servings)')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '0')
    expect(within(dialog).getByRole('button', { name: 'Add to recipe' })).toBeDisabled()
    expect(within(dialog).getByText('Enter an amount above 0.')).toBeInTheDocument()

    // Another food can be chosen from the same sheet.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose a different food' }))
    expect(await within(dialog).findByRole('searchbox', { name: 'Search foods' })).toBeInTheDocument()
  })

  it('does not let a food without calories become an ingredient', async () => {
    const bare = makeFood({ id: 11, name: 'Mystery powder', complete: false, per_100: makeNutrients({ protein_g: 80 }) })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([bare])
    renderEditor('/nutrition/recipes/new')

    const dialog = await pickIngredient('Mystery powder')
    expect(within(dialog).getByRole('status')).toHaveTextContent('This food has no calories, so it cannot be used here.')
    expect(within(dialog).queryByRole('button', { name: 'Add to recipe' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Choose a different food' })).toBeInTheDocument()
  })

  it('shows the API’s message when the save is rejected and lets the user try again', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi
      .spyOn(nutritionApi, 'createRecipe')
      .mockRejectedValueOnce(new ApiError(422, 'The cooked weight is too low for these ingredients.'))
      .mockResolvedValueOnce(makeRecipe())
    renderEditor('/nutrition/recipes/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Porridge')
    await addGranolaAndMilk()
    await userEvent.type(screen.getByLabelText('Cooked weight (g, optional)'), '20')

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The cooked weight is too low for these ingredients.')
    expect(screen.getByRole('heading', { name: 'New recipe' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('shows that it is saving and cannot be saved twice', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const pending = deferred<Recipe>()
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockReturnValue(pending.promise)
    renderEditor('/nutrition/recipes/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Porridge')
    await addGranolaAndMilk()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    const button = screen.getByRole('button', { name: 'Saving…' })
    expect(button).toBeDisabled()
    await userEvent.click(button)
    expect(create).toHaveBeenCalledTimes(1)

    await act(async () => pending.resolve(makeRecipe()))
    expect(await screen.findByTestId('location')).toBeInTheDocument()
  })
})

describe('An unsaved recipe', () => {
  const back = () => userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
  const forward = () => userEvent.click(screen.getByRole('button', { name: 'Phone forward' }))
  const recipe = makeRecipe({ ingredients: [makePortionItem(), milkItem] })

  it('is still there when the user leaves a new recipe and comes back, and is gone once it is saved', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(makeRecipe())
    renderEditor('/nutrition/recipes/new', FROM_LIBRARY)
    // Nothing was kept yet, so nothing says so.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Name'), 'Morning oats')
    await userEvent.clear(screen.getByLabelText('Servings'))
    await userEvent.type(screen.getByLabelText('Servings'), '4')
    await userEvent.type(screen.getByLabelText('Cooked weight (g, optional)'), '500')
    await userEvent.type(screen.getByLabelText('Notes (optional)'), 'Soak overnight.')
    await addGranolaAndMilk()

    // Back to the list by mistake, and into the editor again.
    await back()
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    await forward()

    expect(screen.getByRole('status')).toHaveTextContent('This is the recipe you had not saved yet.')
    expect(screen.getByLabelText('Name')).toHaveValue('Morning oats')
    expect(screen.getByLabelText('Servings')).toHaveValue('4')
    expect(screen.getByLabelText('Cooked weight (g, optional)')).toHaveValue('500')
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Soak overnight.')
    const list = within(screen.getByRole('region', { name: 'Ingredients' }))
    expect(list.getByText('1.5 servings (67.5 g) · 304 kcal · Crunchy Co')).toBeInTheDocument()
    expect(list.getByText('200 ml · 92 kcal')).toBeInTheDocument()

    // The rows that came back can be changed like any other.
    await userEvent.click(screen.getByRole('button', { name: 'Remove Milk' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(create).toHaveBeenCalledWith({
      name: 'Morning oats',
      servings: 4,
      cooked_weight: 500,
      notes: 'Soak overnight.',
      ingredients: [{ food_id: 7, quantity: 1.5, unit: 'serving' }],
    })

    // Saved: the next new recipe starts empty.
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
    await forward()
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('survives a reload of the page', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const first = renderEditor('/nutrition/recipes/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Morning oats')
    await addGranolaAndMilk()
    first.unmount()

    renderEditor('/nutrition/recipes/new')
    expect(screen.getByLabelText('Name')).toHaveValue('Morning oats')
    expect(within(screen.getByRole('region', { name: 'Ingredients' })).getAllByRole('listitem')).toHaveLength(2)
    expect(whole().getByText('395.8')).toBeInTheDocument() // 303.75 + 92, as before the reload
  })

  it('starts over when the user asks to', async () => {
    const first = renderEditor('/nutrition/recipes/new')
    await userEvent.type(screen.getByLabelText('Name'), 'Morning oats')
    first.unmount()

    renderEditor('/nutrition/recipes/new')
    expect(screen.getByLabelText('Name')).toHaveValue('Morning oats')
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.getByLabelText('Servings')).toHaveValue('1')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  it('keeps changes to a saved recipe across leaving, and gives the saved recipe back when they are discarded', async () => {
    const load = vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3', FROM_LIBRARY)

    const name = await screen.findByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Overnight oats with berries')
    await userEvent.click(screen.getByRole('button', { name: 'Remove Milk' }))
    await back()
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    await forward()

    expect(await screen.findByLabelText('Name')).toHaveValue('Overnight oats with berries')
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent('Your changes to this recipe were not saved yet. They are back.')
    expect(within(screen.getByRole('region', { name: 'Ingredients' })).getAllByRole('listitem')).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Overnight oats')
    expect(within(screen.getByRole('region', { name: 'Ingredients' })).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  it('is not kept when nothing was changed, or when a change was put back', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    const name = await screen.findByLabelText('Name')
    expect(sessionStorage).toHaveLength(0)
    await userEvent.type(name, '!')
    expect(sessionStorage).toHaveLength(1)
    await userEvent.type(name, '{Backspace}')
    expect(sessionStorage).toHaveLength(0)
  })

  it('gives way to the recipe as it was saved somewhere else in the meantime', async () => {
    const newer = { ...recipe, name: 'Oats, the new way', updated_at: '2026-12-21T08:00:00Z' }
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValueOnce(recipe).mockResolvedValue(newer)
    const first = renderEditor('/nutrition/recipes/3')
    const name = await screen.findByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'My change')
    first.unmount()

    // The changes were made to a recipe that is no longer what is saved: putting them back would undo the other save.
    renderEditor('/nutrition/recipes/3')
    expect(await screen.findByLabelText('Name')).toHaveValue('Oats, the new way')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  it('is gone once the recipe is deleted', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'deleteRecipe').mockResolvedValue(undefined)
    renderEditor('/nutrition/recipes/3', FROM_LIBRARY)

    await userEvent.type(await screen.findByLabelText('Name'), ' with berries')
    expect(sessionStorage).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Delete recipe' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete recipe?' })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)
  })

  it('stays when a save fails, and does not come back as a draft of something else', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'updateRecipe').mockRejectedValue(new ApiError(500, 'Server exploded'))
    const first = renderEditor('/nutrition/recipes/3')
    await userEvent.type(await screen.findByLabelText('Name'), ' with berries')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
    first.unmount()

    // A new recipe does not get the changes that were made to this one.
    const other = renderEditor('/nutrition/recipes/new')
    expect(screen.getByLabelText('Name')).toHaveValue('')
    other.unmount()

    renderEditor('/nutrition/recipes/3')
    expect(await screen.findByLabelText('Name')).toHaveValue('Overnight oats with berries')
  })

  it('opens the editor as usual when what was kept cannot be read', async () => {
    sessionStorage.setItem('nutrition-draft:0:recipe:new', '{"v":1,"base":null,"form":"{\\"name\\":3}"}')
    renderEditor('/nutrition/recipes/new')
    expect(screen.getByLabelText('Name')).toHaveValue('')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    sessionStorage.setItem('nutrition-draft:0:recipe:new', 'not json')
    cleanup()
    renderEditor('/nutrition/recipes/new')
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })
})

describe('Edit recipe', () => {
  const recipe = makeRecipe({
    servings: 2,
    cooked_weight: 280,
    total_weight: 280,
    notes: 'Soak overnight.',
    ingredients: [makePortionItem(), milkItem],
  })

  it('shows Loading… until the recipe arrives, then the recipe', async () => {
    const pending = deferred<Recipe>()
    const load = vi.spyOn(nutritionApi, 'recipe').mockReturnValue(pending.promise)
    renderEditor('/nutrition/recipes/3')

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    expect(load).toHaveBeenCalledWith(3)

    await act(async () => pending.resolve(recipe))
    expect(screen.getByRole('heading', { name: 'Edit recipe' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Overnight oats')
    expect(screen.getByLabelText('Servings')).toHaveValue('2')
    expect(screen.getByLabelText('Cooked weight (g, optional)')).toHaveValue('280')
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Soak overnight.')
    const list = within(screen.getByRole('region', { name: 'Ingredients' }))
    expect(list.getByText('100 g · 450 kcal · Crunchy Co')).toBeInTheDocument()
    expect(list.getByText('200 ml · 92 kcal')).toBeInTheDocument()
    // 450 + 92 kcal; half of it per serving; the cooked weight split in two.
    expect(whole().getByText('542')).toBeInTheDocument()
    expect(perServing().getByText('271')).toBeInTheDocument()
    expect(perServing().getByText('1 serving is 140 g')).toBeInTheDocument()
  })

  it('changes a portion, removes an ingredient and saves the whole list again', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    const create = vi.spyOn(nutritionApi, 'createRecipe')
    renderEditor('/nutrition/recipes/3', FROM_LIBRARY)

    await userEvent.click(await screen.findByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    // The sheet opens on the portion the ingredient has.
    expect(within(dialog).getByLabelText('Quantity (g)')).toHaveValue('100')
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('450')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Servings (1 bowl)' }))
    await userEvent.click(within(dialog).getByRole('button', { name: '2×' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    expect(screen.getByText('2 servings (90 g) · 405 kcal · Crunchy Co')).toBeInTheDocument()
    expect(whole().getByText('497')).toBeInTheDocument() // 405 + 92

    await userEvent.click(screen.getByRole('button', { name: 'Remove Milk' }))
    expect(screen.queryByText('200 ml · 92 kcal')).not.toBeInTheDocument()
    expect(whole().getByText('405')).toBeInTheDocument()

    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Granola pot')
    await userEvent.clear(screen.getByLabelText('Cooked weight (g, optional)'))
    await userEvent.clear(screen.getByLabelText('Notes (optional)'))
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(update).toHaveBeenCalledWith(3, {
      name: 'Granola pot',
      servings: 2,
      cooked_weight: null,
      notes: null,
      ingredients: [{ food_id: 7, quantity: 2, unit: 'serving' }],
    })
    expect(create).not.toHaveBeenCalled()
    // Opened from the list, saving steps back to it, so one Back then leaves the library.
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('does not offer the recipe itself as an ingredient', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([recipe.food, milk])
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Add ingredient' }))
    const dialog = screen.getByRole('dialog', { name: 'Add ingredient' })
    expect(await within(dialog).findByText('Milk')).toBeInTheDocument()
    expect(within(dialog).queryByText('Overnight oats')).not.toBeInTheDocument()
  })

  it('flags an ingredient whose food was deleted and keeps it unless it is removed', async () => {
    const deleted = makePortionItem({ available: false, food: makeFood({ archived: true }) })
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ ingredients: [deleted, milkItem] }))
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    const list = within(await screen.findByRole('region', { name: 'Ingredients' }))
    const [first, second] = list.getAllByRole('listitem')
    expect(within(first).getByText('This food was deleted. It stays in the recipe until you remove it.')).toBeInTheDocument()
    expect(within(second).queryByText(/This food/)).not.toBeInTheDocument()
    // It still counts: 450 + 92 kcal.
    expect(whole().getByText('542')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(update).toHaveBeenLastCalledWith(
      3,
      expect.objectContaining({
        ingredients: [
          { food_id: 7, quantity: 100, unit: 'g' },
          { food_id: 8, quantity: 200, unit: 'ml' },
        ],
      }),
    )
  })

  it('leaves a removed deleted ingredient out of the saved list', async () => {
    const deleted = makePortionItem({ available: false, food: makeFood({ archived: true }) })
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ ingredients: [deleted, milkItem] }))
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Remove Granola' }))
    expect(screen.queryByText(/This food was deleted/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(update).toHaveBeenCalledWith(3, expect.objectContaining({ ingredients: [{ food_id: 8, quantity: 200, unit: 'ml' }] }))
  })

  it('asks for a new portion when the food lost its serving size, and for removal when the food is gone', async () => {
    const noServing = makePortionItem({ food: makeFood({ serving_size: null, serving_label: null }), quantity: 2, unit: 'serving', amount: 90 })
    const gone = makePortionItem({ id: 5, food: null, food_id: null, food_name: 'Old cereal', brand: null, available: false })
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ ingredients: [noServing, gone] }))
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    expect(await screen.findByText('This food no longer has a serving size. Change the portion.')).toBeInTheDocument()
    expect(screen.getByText('This food no longer exists. Remove it to save.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change the portion of Old cereal' })).not.toBeInTheDocument()
    // Neither can be worked out, so neither is in the preview.
    expect(whole().getByText('–')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(screen.getByText('Change or remove the marked ingredients before saving.')).toHaveAttribute('role', 'alert')
    expect(update).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Remove Old cereal' }))
    await userEvent.click(screen.getByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    // The old portion cannot be used, so the sheet starts from the food's default.
    expect(within(dialog).getByLabelText('Quantity (g)')).toHaveValue('100')
    await userEvent.click(within(dialog).getByRole('button', { name: '50 g' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    expect(screen.queryByText(/no longer has a serving size/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(update).toHaveBeenCalledWith(3, expect.objectContaining({ ingredients: [{ food_id: 7, quantity: 50, unit: 'g' }] }))
  })

  it('keeps and counts a deleted ingredient that lost its serving size, with the amount the recipe has stored', async () => {
    // Granola lost its serving size and was deleted after that. The recipe has stored 2 servings of 45 g, 90 g.
    // Saving works the ingredient out again from the food as it was deleted, without a serving size, so the
    // API would refuse "2 servings": the row is the stored 90 g instead.
    const lostServing = makePortionItem({
      available: false,
      food: makeFood({ archived: true, serving_size: null, serving_label: null }),
      serving_size: 45,
      quantity: 2,
      unit: 'serving',
      amount: 90,
      nutrients: makeNutrients({ energy_kcal: 405, protein_g: 9, carbs_g: 54, fat_g: 16.2, sugar_g: 18 }),
    })
    const deletedRecipe = makePortionItem({
      id: 6,
      available: false,
      food: makeFood({ id: 31, source: 'recipe', name: 'Pesto', brand: null, recipe_id: 9, archived: true }),
    })
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ ingredients: [lostServing, deletedRecipe] }))
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    const list = within(await screen.findByRole('region', { name: 'Ingredients' }))
    const [first, second] = list.getAllByRole('listitem')
    expect(within(first).getByText('90 g · 405 kcal · Crunchy Co')).toBeInTheDocument()
    expect(within(first).getByText('This food was deleted. It stays in the recipe until you remove it.')).toBeInTheDocument()
    expect(within(second).getByText('This recipe was deleted. It stays in the recipe until you remove it.')).toBeInTheDocument()
    // Both count: 405 + 450 kcal, 90 g + 100 g.
    expect(whole().getByText('855')).toBeInTheDocument()
    expect(whole().getByText('190 g in total')).toBeInTheDocument()
    // The user changed nothing, so nothing is kept as unsaved work.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(sessionStorage).toHaveLength(0)

    // The portion sheet opens on the amount the recipe has.
    await userEvent.click(within(first).getByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    expect(within(dialog).getByLabelText('Quantity (g)')).toHaveValue('90')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))

    // Nothing has to be put right first: a save goes through, with the portion in the unit the API takes.
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(screen.queryByText('Change or remove the marked ingredients before saving.')).not.toBeInTheDocument()
    expect(update).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        ingredients: [
          { food_id: 7, quantity: 90, unit: 'g' },
          { food_id: 31, quantity: 100, unit: 'g' },
        ],
      }),
    )
  })

  it('asks for a new portion of a deleted ingredient when what the recipe has stored cannot stand in for it', async () => {
    // Granola was changed from g to ml and lost its serving size before it was deleted. The 90 g the recipe has
    // stored say nothing about ml, so the portion has to be given again.
    const otherBasis = makePortionItem({
      available: false,
      food: makeFood({ archived: true, basis: 'ml', serving_size: null, serving_label: null }),
      basis: 'g',
      serving_size: 45,
      quantity: 2,
      unit: 'serving',
      amount: 90,
    })
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ ingredients: [otherBasis, milkItem] }))
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3')

    const list = within(await screen.findByRole('region', { name: 'Ingredients' }))
    const [first] = list.getAllByRole('listitem')
    // The row says that the food was deleted: its serving size cannot be put back, only the portion can change.
    expect(within(first).getByText('This food was deleted and no longer has a serving size. Change the portion.')).toBeInTheDocument()
    // Only the milk can be worked out so far.
    expect(whole().getByText('92')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(screen.getByText('Change or remove the marked ingredients before saving.')).toHaveAttribute('role', 'alert')
    expect(update).not.toHaveBeenCalled()

    await userEvent.click(within(first).getByRole('button', { name: 'Change the portion of Granola' }))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    expect(within(dialog).getByLabelText('Quantity (ml)')).toHaveValue('100')
    await userEvent.click(within(dialog).getByRole('button', { name: '250 ml' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Update portion' }))
    // With a portion that fits it is a deleted food like any other: it stays, and it counts (1125 + 92 kcal).
    expect(within(first).getByText('This food was deleted. It stays in the recipe until you remove it.')).toBeInTheDocument()
    expect(whole().getByText('1217')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(update).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        ingredients: [
          { food_id: 7, quantity: 250, unit: 'ml' },
          { food_id: 8, quantity: 200, unit: 'ml' },
        ],
      }),
    )
  })

  it('deletes the recipe only after the confirm step', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    const remove = vi.spyOn(nutritionApi, 'deleteRecipe').mockResolvedValue(undefined)
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete recipe' }))
    let dialog = screen.getByRole('dialog', { name: 'Delete recipe?' })
    expect(within(dialog).getByText('Delete Overnight oats? Diary entries you already logged from it are kept.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Delete recipe' }))
    dialog = screen.getByRole('dialog', { name: 'Delete recipe?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(remove).toHaveBeenCalledWith(3)
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('cuts a very long name in the delete question, so that it fits a narrow sheet', async () => {
    const long = 'post_workout_protein_shake_with_banana_and_oats_'.repeat(4)
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(makeRecipe({ name: long }))
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete recipe' }))
    const question = within(screen.getByRole('dialog', { name: 'Delete recipe?' })).getByText(/^Delete post/)
    expect(question.textContent).not.toContain(long)
    expect(question.textContent).toMatch(/^Delete post_workout_protein_sha\u200bke_.*…\? Diary entries/)
  })

  it('shows why a delete failed and stays on the recipe', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'deleteRecipe').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete recipe' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete recipe?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.getByLabelText('Name')).toHaveValue('Overnight oats')
  })

  it('treats deleting a recipe that is already gone as done', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'deleteRecipe').mockRejectedValue(new ApiError(404, 'Recipe not found'))
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Delete recipe' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
  })

  it('shows the API’s message when an update is rejected', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    vi.spyOn(nutritionApi, 'updateRecipe').mockRejectedValue(new ApiError(422, 'The cooked weight is too low for these ingredients.'))
    renderEditor('/nutrition/recipes/3')

    await userEvent.click(await screen.findByRole('button', { name: 'Save recipe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The cooked weight is too low for these ingredients.')
    expect(screen.getByRole('button', { name: 'Save recipe' })).toBeEnabled()
    expect(screen.queryByTestId('location')).not.toBeInTheDocument()
  })

  it('says so when the recipe does not exist', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockRejectedValue(new ApiError(404, 'Recipe not found'))
    renderEditor('/nutrition/recipes/99')

    expect(await screen.findByRole('status')).toHaveTextContent('This recipe was not found. It may have been deleted.')
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save recipe' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Go to your recipes' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
  })

  it('treats an address that is not a recipe number as not found, without asking the API', async () => {
    const load = vi.spyOn(nutritionApi, 'recipe')
    renderEditor('/nutrition/recipes/oats')
    expect(await screen.findByRole('status')).toHaveTextContent('This recipe was not found.')
    expect(load).not.toHaveBeenCalled()
  })

  it('shows the error when the recipe cannot be loaded', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderEditor('/nutrition/recipes/3')
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.queryByRole('button', { name: 'Save recipe' })).not.toBeInTheDocument()
  })

  it('the header arrow steps back to the list it was opened from', async () => {
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(recipe)
    renderEditor('/nutrition/recipes/3', FROM_LIBRARY)

    await screen.findByLabelText('Name')
    await userEvent.click(screen.getByRole('link', { name: 'Back to recipes' }))
    expect(await screen.findByTestId('location')).toHaveTextContent('/nutrition/library?tab=recipes')
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })
})
