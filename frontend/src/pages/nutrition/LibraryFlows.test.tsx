import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { mealLabel } from '../../components/nutrition/portion'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import { makeEntry, makeFood, makeNutrients, makePortionItem, makeRecipe, makeSavedMeal } from '../../test/nutritionFixtures'
import type { DayLog, LogEntry, LogSavedMealResult, MealType, Recipe } from '../../types/nutrition'
import { todayIso } from '../../utils/dates'
import NutritionPage from './NutritionPage'

// The recipe and saved-meal screens through the app's real routes: these tests are about the
// wiring between them, the library and the diary. Each screen's own behaviour is tested next to it.

const DATE = '2026-12-20'
const SLOTS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

function day(entries: LogEntry[] = [], date = DATE): DayLog {
  const kcal = (list: LogEntry[]) => makeNutrients({ energy_kcal: list.reduce((sum, e) => sum + (e.nutrients.energy_kcal ?? 0), 0) })
  return {
    date,
    entries,
    meals: SLOTS.map((meal) => {
      const list = entries.filter((e) => e.meal === meal)
      return { meal, nutrients: kcal(list), entry_count: list.length }
    }),
    totals: kcal(entries),
    targets: { energy_kcal: null, protein_g: null, carbs_g: null, fat_g: null },
  }
}

/** The app's nutrition routes with Home before them in history, and a stand-in for the phone's Back button. */
function renderAfterHome(path: string) {
  function BackButton() {
    const navigate = useNavigate()
    return <button onClick={() => navigate(-1)}>Phone back</button>
  }
  render(
    <MemoryRouter initialEntries={['/home', path]} initialIndex={1}>
      <BackButton />
      <Routes>
        <Route path="/home" element={<h1>Home</h1>} />
        <Route path="/nutrition/*" element={<NutritionPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** A promise the test settles when it chooses, for a request that is still in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const phoneBack = () => userEvent.click(screen.getByRole('button', { name: 'Phone back' }))

describe('Leaving the library', () => {
  it('opened from the diary, its arrow steps back to the day it was opened from, so one Back then leaves the diary', async () => {
    const loadDay = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day())
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([])
    renderAfterHome(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('link', { name: 'My foods' }))
    expect(screen.getByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    // Another tab of the library is still the library that was opened from the diary.
    await userEvent.click(screen.getByRole('button', { name: 'Recipes' }))
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Back to the food diary' }))

    // The day that was on screen, not a new copy of the diary on today.
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    expect(loadDay).toHaveBeenLastCalledWith(DATE)
    expect(loadDay).not.toHaveBeenCalledWith(todayIso())
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('opened directly, its arrow puts the diary in its place, so Back does not reopen the library', async () => {
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([], todayIso()))
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    renderAfterHome('/nutrition/library')

    await userEvent.click(screen.getByRole('link', { name: 'Back to the food diary' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('a recipe that is gone, opened from the list, leads back to the list and not to a second copy of it', async () => {
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([makeRecipe()])
    vi.spyOn(nutritionApi, 'recipe').mockRejectedValue(new ApiError(404, 'Recipe not found'))
    renderAfterHome('/nutrition/library?tab=recipes')

    await userEvent.click(await screen.findByRole('link', { name: /Overnight oats/ }))
    expect(await screen.findByText('This recipe was not found. It may have been deleted.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Go to your recipes' }))

    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recipes' })).toHaveAttribute('aria-pressed', 'true')
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('a meal that cannot be logged is edited from its Log sheet, and the library is still one Back from leaving', async () => {
    const stale = makeSavedMeal({ items: [makePortionItem({ food: null, available: false })] })
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([stale])
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(stale)
    renderAfterHome('/nutrition/library?tab=meals')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Usual breakfast' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Log Usual breakfast' })).getByRole('link', { name: 'Edit this meal' }))
    expect(await screen.findByLabelText('Name')).toHaveValue('Usual breakfast')

    await userEvent.click(screen.getByRole('link', { name: 'Back to saved meals' }))
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Meals' })).toHaveAttribute('aria-pressed', 'true')
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('does not step back again when a recipe is saved after the user has left its editor', async () => {
    const oats = makeRecipe()
    const saving = deferred<Recipe>()
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([oats])
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(oats)
    vi.spyOn(nutritionApi, 'updateRecipe').mockReturnValue(saving.promise)
    renderAfterHome('/nutrition/library?tab=recipes')

    await userEvent.click(await screen.findByRole('link', { name: /Overnight oats/ }))
    expect(await screen.findByLabelText('Name')).toHaveValue('Overnight oats')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    // The save is slow and the user goes back to the list in the meantime.
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()

    await act(async () => saving.resolve(oats))
    // The answer finds the user in the library and leaves them there: one more step back would be out of the diary.
    expect(screen.getByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Home' })).not.toBeInTheDocument()
  })

  it('does not step back again when a meal is deleted after the user has left its editor', async () => {
    const breakfast = makeSavedMeal()
    const deleting = deferred<void>()
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    vi.spyOn(nutritionApi, 'savedMeal').mockResolvedValue(breakfast)
    vi.spyOn(nutritionApi, 'deleteSavedMeal').mockReturnValue(deleting.promise)
    renderAfterHome('/nutrition/library?tab=meals')

    await userEvent.click(await screen.findByRole('link', { name: /Usual breakfast/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete meal' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete meal?' })).getByRole('button', { name: 'Delete' }))
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()

    await act(async () => deleting.resolve())
    expect(screen.getByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Home' })).not.toBeInTheDocument()
  })

  it('does not open the diary when a meal is logged after the user has left the library', async () => {
    const logging = deferred<LogSavedMealResult>()
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([makeSavedMeal()])
    vi.spyOn(nutritionApi, 'logSavedMeal').mockReturnValue(logging.promise)
    const loadDay = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([], todayIso()))
    renderAfterHome('/nutrition/library?tab=meals')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Usual breakfast' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Log Usual breakfast' })).getByRole('button', { name: /^Add to / }))
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()

    await act(async () => logging.resolve({ entries: [makeEntry()], skipped: [] }))
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
    expect(loadDay).not.toHaveBeenCalled()
  })
})

describe('Recipes in the library', () => {
  it('makes a recipe from the Recipes tab and comes back to the list with it, one Back from leaving', async () => {
    const oats = makeRecipe()
    const list = vi.spyOn(nutritionApi, 'recipes').mockResolvedValueOnce([]).mockResolvedValueOnce([oats])
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([makeFood()])
    const create = vi.spyOn(nutritionApi, 'createRecipe').mockResolvedValue(oats)
    renderAfterHome('/nutrition/library?tab=recipes')

    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'New recipe' }))
    expect(screen.getByRole('heading', { name: 'New recipe' })).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Name'), 'Overnight oats')
    await userEvent.click(screen.getByRole('button', { name: 'Add ingredient' }))
    const dialog = screen.getByRole('dialog', { name: 'Add ingredient' })
    await userEvent.click(await within(dialog).findByText('Granola'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))

    expect(create).toHaveBeenCalledWith({
      name: 'Overnight oats',
      servings: 1,
      cooked_weight: null,
      notes: null,
      ingredients: [{ food_id: 7, quantity: 1, unit: 'serving' }],
    })
    // Back on the Recipes tab, which asks for the list again and now has the recipe.
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recipes' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('link', { name: /Overnight oats/ })).toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('opens a recipe from the list, deletes it and comes back to the list without it', async () => {
    const oats = makeRecipe()
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValueOnce([oats]).mockResolvedValueOnce([])
    const load = vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(oats)
    const remove = vi.spyOn(nutritionApi, 'deleteRecipe').mockResolvedValue(undefined)
    renderAfterHome('/nutrition/library?tab=recipes')

    await userEvent.click(await screen.findByRole('link', { name: /Overnight oats/ }))
    expect(await screen.findByLabelText('Name')).toHaveValue('Overnight oats')
    expect(load).toHaveBeenCalledWith(3)

    await userEvent.click(screen.getByRole('button', { name: 'Delete recipe' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete recipe?' })).getByRole('button', { name: 'Delete' }))
    expect(remove).toHaveBeenCalledWith(3)
    expect(await screen.findByText(/No recipes yet/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('logs a recipe from the list like any food: its portion step, then the diary', async () => {
    const oats = makeRecipe()
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([oats])
    const load = vi.spyOn(nutritionApi, 'food').mockResolvedValue(oats.food)
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(makeEntry())
    const loadDay = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([], todayIso()))
    renderAfterHome('/nutrition/library?tab=recipes')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Overnight oats' }))
    expect(await screen.findByRole('heading', { name: 'Overnight oats' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledWith(30)
    // One serving of 50 g at 450 kcal per 100 g.
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('225')
    await userEvent.click(screen.getByRole('button', { name: /^Add to / }))

    expect(add).toHaveBeenCalledWith(expect.objectContaining({ food_id: 30, eaten_on: todayIso(), quantity: 1, unit: 'serving' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    expect(loadDay).toHaveBeenCalledWith(todayIso())
  })

  it('shows a recipe as it is now when the user comes back to its portion step after editing it', async () => {
    const oats = makeRecipe()
    // Saved with 4 servings instead of 2: a serving is 25 g, not 50 g.
    const lighter = { ...oats.food, serving_size: 25 }
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([oats])
    vi.spyOn(nutritionApi, 'recipe').mockResolvedValue(oats)
    const update = vi.spyOn(nutritionApi, 'updateRecipe').mockResolvedValue({ ...oats, servings: 4, food: lighter })
    const load = vi.spyOn(nutritionApi, 'food').mockResolvedValueOnce(oats.food).mockResolvedValue(lighter)
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(makeEntry())
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([], todayIso()))
    renderAfterHome('/nutrition/library?tab=recipes')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Overnight oats' }))
    expect(await screen.findByTestId('portion-kcal')).toHaveTextContent('225')
    await userEvent.click(screen.getByRole('link', { name: 'Edit recipe' }))
    const servings = await screen.findByLabelText('Servings')
    await userEvent.clear(servings)
    await userEvent.type(servings, '4')
    await userEvent.click(screen.getByRole('button', { name: 'Save recipe' }))
    expect(update).toHaveBeenCalledWith(3, expect.objectContaining({ servings: 4 }))

    // The Recipes tab took the editor's place. Back returns to the portion step, which history kept with the old food.
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Overnight oats' })).toBeInTheDocument()
    // The food was asked for again: one serving is now 25 g at 450 kcal per 100 g.
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByText(/^Serving: .*25 g$/)).toBeInTheDocument()
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('112.5')

    await userEvent.click(screen.getByRole('button', { name: /^Add to / }))
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ food_id: 30, quantity: 1, unit: 'serving' }))
  })
})

describe('Saved meals in the library and the diary', () => {
  const breakfast = makeSavedMeal({ items: [makePortionItem(), makePortionItem({ id: 2 })] })

  it('makes a meal from the Meals tab and comes back to the list with it', async () => {
    const list = vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValueOnce([]).mockResolvedValueOnce([breakfast])
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([makeFood()])
    const create = vi.spyOn(nutritionApi, 'createSavedMeal').mockResolvedValue(breakfast)
    renderAfterHome('/nutrition/library?tab=meals')

    expect(await screen.findByText(/No saved meals yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'New meal' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Usual breakfast')
    await userEvent.click(screen.getByRole('button', { name: 'Add food' }))
    const dialog = screen.getByRole('dialog', { name: 'Add food' })
    await userEvent.click(await within(dialog).findByText('Granola'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to meal' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save meal' }))

    expect(create).toHaveBeenCalledWith({ name: 'Usual breakfast', items: [{ food_id: 7, quantity: 1, unit: 'serving' }] })
    expect(await screen.findByRole('link', { name: /Usual breakfast/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Meals' })).toHaveAttribute('aria-pressed', 'true')
    expect(list).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('logs a meal from the Meals tab to today and shows the diary', async () => {
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    const log = vi.spyOn(nutritionApi, 'logSavedMeal').mockResolvedValue({ entries: [makeEntry()], skipped: [] })
    const loadDay = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([], todayIso()))
    renderAfterHome('/nutrition/library?tab=meals')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Usual breakfast' }))
    const dialog = screen.getByRole('dialog', { name: 'Log Usual breakfast' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Snack' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to Snack' }))

    expect(log).toHaveBeenCalledWith(4, { eaten_on: todayIso(), meal: 'snack' })
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    await waitFor(() => expect(loadDay).toHaveBeenCalledWith(todayIso()))
  })

  it('saves a meal slot of the diary as a meal and leads to the Meals tab', async () => {
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([makeEntry({ eaten_on: DATE }), makeEntry({ id: 2, eaten_on: DATE })]))
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(breakfast)
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    renderAfterHome(`/nutrition?date=${DATE}`)

    // Only a slot with entries offers it.
    const slot = await screen.findByRole('region', { name: 'Breakfast' })
    expect(within(screen.getByRole('region', { name: 'Lunch' })).queryByRole('button', { name: /^Save as meal/ })).not.toBeInTheDocument()
    await userEvent.click(within(slot).getByRole('button', { name: 'Save as meal: breakfast' }))
    const dialog = screen.getByRole('dialog', { name: 'Save breakfast as a meal' })
    const name = within(dialog).getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Usual breakfast')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))

    expect(save).toHaveBeenCalledWith({ name: 'Usual breakfast', eaten_on: DATE, meal: 'breakfast' })
    await userEvent.click(await within(dialog).findByRole('link', { name: 'See your saved meals' }))
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Meals' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('link', { name: /Usual breakfast/ })).toBeInTheDocument()

    // The library was opened from that day: its arrow steps back to it, and one Back then leaves the diary.
    await userEvent.click(screen.getByRole('link', { name: 'Back to the food diary' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    await phoneBack()
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('adds a saved meal from the Add food screen to the day and slot it was opened for', async () => {
    const loadDay = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day())
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    vi.spyOn(nutritionApi, 'savedMeals').mockResolvedValue([breakfast])
    const log = vi.spyOn(nutritionApi, 'logSavedMeal').mockResolvedValue({ entries: [makeEntry()], skipped: [] })
    renderAfterHome(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('link', { name: 'Add food to dinner' }))
    await userEvent.click(screen.getByRole('button', { name: 'Saved meals' }))
    await userEvent.click(await screen.findByRole('button', { name: /Usual breakfast/ }))
    expect(within(screen.getByRole('group', { name: 'Meal' })).getByRole('button', { name: mealLabel('dinner') })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add to Dinner' }))

    expect(log).toHaveBeenCalledWith(4, { eaten_on: DATE, meal: 'dinner' })
    // Back on the day it was opened from, which is fetched again; one Back then leaves the diary.
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    await waitFor(() => expect(loadDay).toHaveBeenCalledTimes(2))
    expect(loadDay).toHaveBeenLastCalledWith(DATE)
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })
})
