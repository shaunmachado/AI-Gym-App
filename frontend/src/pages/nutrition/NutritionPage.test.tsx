import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyNutrients } from '../../components/nutrition/portion'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { DayLog, Food, LogEntry, MealType, Nutrients } from '../../types/nutrition'
import { todayIso } from '../../utils/dates'
import NutritionPage from './NutritionPage'

const DATE = '2026-12-20'

const nutrients = (values: Partial<Nutrients>): Nutrients => ({ ...emptyNutrients(), ...values })

const entry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 1,
  food_id: 5,
  eaten_on: DATE,
  meal: 'breakfast',
  food_name: 'Rolled oats',
  brand: 'Oatly Farm',
  basis: 'g',
  serving_size: 40,
  quantity: 1.5,
  unit: 'serving',
  amount: 60,
  nutrients: nutrients({ energy_kcal: 233.4, protein_g: 10.14, carbs_g: 39.78, fat_g: 4.14 }),
  per_100: nutrients({ energy_kcal: 389, protein_g: 16.9, carbs_g: 66.3, fat_g: 6.9 }),
  ...overrides,
})

function day(entries: LogEntry[], targets: DayLog['targets'] = { energy_kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 70 }): DayLog {
  const sum = (list: LogEntry[]) =>
    nutrients({
      energy_kcal: list.reduce((t, e) => t + (e.nutrients.energy_kcal ?? 0), 0),
      protein_g: list.reduce((t, e) => t + (e.nutrients.protein_g ?? 0), 0),
      carbs_g: list.reduce((t, e) => t + (e.nutrients.carbs_g ?? 0), 0),
      fat_g: list.reduce((t, e) => t + (e.nutrients.fat_g ?? 0), 0),
    })
  const meals: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']
  return {
    date: DATE,
    entries,
    meals: meals.map((meal) => {
      const list = entries.filter((e) => e.meal === meal)
      return { meal, nutrients: sum(list), entry_count: list.length }
    }),
    totals: sum(entries),
    targets,
  }
}

const food = (overrides: Partial<Food> = {}): Food => ({
  id: 7,
  source: 'open_food_facts',
  barcode: '5000112637922',
  name: 'Granola',
  brand: 'Crunchy Co',
  basis: 'g',
  serving_size: 45,
  serving_label: '1 bowl',
  image_url: null,
  per_100: nutrients({ energy_kcal: 450, protein_g: 10, carbs_g: 60, fat_g: 18, sugar_g: 20 }),
  is_custom: false,
  is_saved: false,
  recipe_id: null,
  archived: false,
  complete: true,
  ...overrides,
})

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/nutrition/*" element={<NutritionPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** The diary with Home before it in history, and a stand-in for the phone's Back button. */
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
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('Day view', () => {
  it('shows totals against targets and lists entries by meal', async () => {
    const lunch = entry({
      id: 2,
      meal: 'lunch',
      food_name: 'Orange juice',
      brand: null,
      basis: 'ml',
      serving_size: null,
      quantity: 250,
      unit: 'ml',
      amount: 250,
      nutrients: nutrients({ energy_kcal: 112.5, protein_g: 1.75, carbs_g: 26, fat_g: 0.5 }),
      per_100: nutrients({ energy_kcal: 45, protein_g: 0.7, carbs_g: 10.4, fat_g: 0.2 }),
    })
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([entry(), lunch]))
    renderAt(`/nutrition?date=${DATE}`)

    expect(await screen.findByTestId('kcal-eaten')).toHaveTextContent('346/ 2,000 kcal')
    expect(load).toHaveBeenCalledWith(DATE)
    expect(screen.getByTestId('kcal-left')).toHaveTextContent('1,654kcal left')
    expect(screen.getByTestId('total-protein_g')).toHaveTextContent('11.9 / 150 g')
    expect(screen.getByRole('progressbar', { name: 'Calories' })).toHaveAttribute('aria-valuenow', '346')

    const breakfast = screen.getByRole('region', { name: 'Breakfast' })
    expect(within(breakfast).getByText('Rolled oats')).toBeInTheDocument()
    expect(within(breakfast).getByText('Oatly Farm · 1.5 servings (60 g)')).toBeInTheDocument()
    expect(within(breakfast).getByText('P 10.1 · C 39.8 · F 4.1')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Lunch' })).getByText('250 ml')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Dinner' })).getByText('Nothing logged yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add food to dinner' })).toHaveAttribute(
      'href',
      `/nutrition/add?meal=dinner&date=${DATE}`,
    )
  })

  it('shows empty states and moves between days', async () => {
    const load = vi.spyOn(nutritionApi, 'day').mockImplementation(async () => day([], { energy_kcal: null, protein_g: null, carbs_g: null, fat_g: null }))
    renderAt(`/nutrition?date=${DATE}`)
    expect(await screen.findAllByText('Nothing logged yet.')).toHaveLength(4)
    expect(screen.getByText('Set a daily calorie target')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('2026-12-19'))
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('2026-12-21'))
  })

  it('deletes an entry after confirming and reloads', async () => {
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValueOnce(day([entry()])).mockResolvedValueOnce(day([]))
    const remove = vi.spyOn(nutritionApi, 'deleteEntry').mockResolvedValue(undefined)
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Rolled oats' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete entry?' })
    expect(remove).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(remove).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.getAllByText('Nothing logged yet.')).toHaveLength(4))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the day on screen while it reloads after a change', async () => {
    const reloaded = deferred<DayLog>()
    vi.spyOn(nutritionApi, 'day').mockResolvedValueOnce(day([entry()])).mockReturnValueOnce(reloaded.promise)
    vi.spyOn(nutritionApi, 'deleteEntry').mockResolvedValue(undefined)
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Rolled oats' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // The reload has not answered yet: the diary is still there, not replaced by "Loading…".
    expect(screen.getByTestId('kcal-eaten')).toHaveTextContent('233')
    expect(screen.getByRole('region', { name: 'Snack' })).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()

    await act(async () => reloaded.resolve(day([])))
    expect(screen.getAllByText('Nothing logged yet.')).toHaveLength(4)
  })

  it('shows Loading… for a day that has no data yet', async () => {
    const other = deferred<DayLog>()
    vi.spyOn(nutritionApi, 'day').mockResolvedValueOnce(day([entry()])).mockReturnValueOnce(other.promise)
    renderAt(`/nutrition?date=${DATE}`)
    await screen.findByText('Rolled oats')

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('Rolled oats')).not.toBeInTheDocument()
  })

  it('shows why a delete failed', async () => {
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([entry()]))
    vi.spyOn(nutritionApi, 'deleteEntry').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Rolled oats' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete entry?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('cuts a very long food name in the delete question, so that it fits a narrow sheet', async () => {
    const long = 'post_workout_protein_shake_with_banana_and_oats_'.repeat(4)
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([entry({ food_name: long })]))
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: `Delete ${long}` }))
    const question = within(screen.getByRole('dialog', { name: 'Delete entry?' })).getByText(/^Remove /)
    // The name is cut off and gets places to wrap: a run without spaces would stick out of the sheet.
    expect(question.textContent).not.toContain(long)
    expect(question.textContent).toMatch(/^Remove post_workout_protein_sha\u200bke_.*… from this day\?$/)
  })

  it('treats deleting an entry that is already gone as done, and reloads the day', async () => {
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValueOnce(day([entry()])).mockResolvedValueOnce(day([]))
    vi.spyOn(nutritionApi, 'deleteEntry').mockRejectedValue(new ApiError(404, 'Log entry not found'))
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Delete Rolled oats' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Nothing logged yet.')).toHaveLength(4))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('closes the edit sheet and reloads the day when the entry is already gone', async () => {
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValueOnce(day([entry()])).mockResolvedValueOnce(day([]))
    vi.spyOn(nutritionApi, 'updateEntry').mockRejectedValue(new ApiError(404, 'Log entry not found'))
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Rolled oats' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Nothing logged yet.')).toHaveLength(4))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('falls back to today for a date that does not exist', async () => {
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAt('/nutrition?date=2026-02-31')
    await screen.findByTestId('kcal-eaten')
    expect(load).toHaveBeenCalledWith(todayIso())
    expect(screen.getByText('Today')).toBeInTheDocument()
  })

  it('edits an entry with a live preview', async () => {
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([entry()]))
    const update = vi.spyOn(nutritionApi, 'updateEntry').mockResolvedValue(entry())
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Rolled oats' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Rolled oats' })
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('233.4')
    await userEvent.click(within(dialog).getByRole('button', { name: '2×' }))
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('311.2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Snack' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(update).toHaveBeenCalledWith(1, { quantity: 2, unit: 'serving', meal: 'snack' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('previews an edit from the entry’s per-100 snapshot, not from its rounded totals', async () => {
    // 3 g at 52.5 kcal per 100 g is stored as 1.58 kcal; scaling that back up would give 52.67.
    const sip = entry({
      serving_size: null,
      quantity: 3,
      unit: 'g',
      amount: 3,
      nutrients: nutrients({ energy_kcal: 1.58, protein_g: 0.03 }),
      per_100: nutrients({ energy_kcal: 52.5, protein_g: 0.9 }),
    })
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([sip]))
    renderAt(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Edit Rolled oats' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Rolled oats' })
    await userEvent.click(within(dialog).getByRole('button', { name: '100 g' }))
    expect(within(dialog).getByTestId('portion-kcal')).toHaveTextContent('52.5')
    expect(within(within(dialog).getByLabelText('This portion')).getByText('0.9 g')).toBeInTheDocument()
  })

  it('saves targets', async () => {
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    const save = vi.spyOn(nutritionApi, 'setTargets').mockResolvedValue({ energy_kcal: 2500, protein_g: 150, carbs_g: 200, fat_g: null })
    renderAt(`/nutrition?date=${DATE}`)
    await screen.findByTestId('kcal-eaten')
    await userEvent.click(screen.getByRole('button', { name: 'Targets' }))
    const calories = screen.getByLabelText('Calories (kcal)')
    await userEvent.clear(calories)
    await userEvent.type(calories, '100')
    await userEvent.clear(screen.getByLabelText('Fat (g)'))
    await userEvent.click(screen.getByRole('button', { name: 'Save targets' }))
    expect(screen.getByText('Enter a whole number from 500 to 10000.')).toBeInTheDocument()
    expect(save).not.toHaveBeenCalled()

    await userEvent.clear(calories)
    await userEvent.type(calories, '2500')
    await userEvent.click(screen.getByRole('button', { name: 'Save targets' }))
    expect(save).toHaveBeenCalledWith({ energy_kcal: 2500, protein_g: 150, carbs_g: 200, fat_g: null })
  })
})

describe('Add food', () => {
  async function scanByTyping(code: string) {
    await userEvent.click(screen.getByRole('button', { name: 'Scan barcode' }))
    await userEvent.type(screen.getByLabelText('Type the barcode'), code)
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }))
  }

  it('finds a barcode, shows the live portion and logs it with the right body', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    const lookup = vi.spyOn(nutritionApi, 'foodByBarcode').mockResolvedValue(food())
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(entry())
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAt(`/nutrition/add?meal=lunch&date=${DATE}`)

    await scanByTyping('5000112637922')
    expect(lookup).toHaveBeenCalledWith('5000112637922')
    expect(await screen.findByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Food Facts' })).toHaveAttribute('href', 'https://world.openfoodfacts.org')
    expect(screen.getByRole('link', { name: 'ODbL' })).toHaveAttribute('href', 'https://opendatacommons.org/licenses/odbl/1.0/')

    // 1 serving of 45 g by default: 450 * 45 / 100
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('202.5')
    expect(within(screen.getByLabelText('This portion')).getByText('9 g')).toBeInTheDocument() // sugar 20 * 45 / 100
    await userEvent.click(screen.getByRole('button', { name: 'g' }))
    const quantity = screen.getByLabelText('Quantity (g)')
    expect(quantity).toHaveValue('45')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '30')
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('135')

    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(add).toHaveBeenCalledWith({ food_id: 7, eaten_on: DATE, meal: 'lunch', quantity: 30, unit: 'g' })
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
  })

  it('goes back to the day it was opened from after logging, so one Back leaves the diary', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(entry())
    const load = vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAfterHome(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('link', { name: 'Add food to lunch' }))
    await userEvent.click(await screen.findByText('Granola'))
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2)) // the day is fetched again, with the new entry
    expect(load).toHaveBeenLastCalledWith(DATE)

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('opened directly, replaces the add screen in history after logging, so Back does not reopen it', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(entry())
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAfterHome(`/nutrition/add?meal=lunch&date=${DATE}`)

    await userEvent.click(await screen.findByText('Granola'))
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('the header arrow steps back to the day, so one Back then leaves the diary', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAfterHome(`/nutrition?date=${DATE}`)

    await userEvent.click(await screen.findByRole('link', { name: 'Add food to lunch' }))
    await userEvent.click(await screen.findByRole('link', { name: 'Back to the day' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('opened directly, the header arrow replaces the add screen with the day', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAfterHome(`/nutrition/add?meal=lunch&date=${DATE}`)

    await userEvent.click(await screen.findByRole('link', { name: 'Back to the day' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  it('keeps an impossible date out of the log request', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(entry())
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAt('/nutrition/add?meal=lunch&date=2026-04-31')

    await userEvent.click(await screen.findByText('Granola'))
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ eaten_on: todayIso() }))
  })

  it('opens the create form with the barcode when the product is not found', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new ApiError(404, 'Not found'))
    const create = vi.spyOn(nutritionApi, 'createFood').mockResolvedValue(food({ id: 12, source: 'custom', is_custom: true, name: 'Mystery bar' }))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await scanByTyping('12345678')
    expect(await screen.findByText(/We couldn't find this product/)).toBeInTheDocument()
    expect(screen.getByLabelText('Barcode (optional)')).toHaveValue('12345678')

    await userEvent.type(screen.getByLabelText('Name'), 'Mystery bar')
    await userEvent.type(screen.getByLabelText('Calories (kcal)'), '400')
    await userEvent.click(screen.getByRole('button', { name: 'Save food' }))
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mystery bar', barcode: '12345678' }))
    expect(await screen.findByRole('heading', { name: 'Mystery bar' })).toBeInTheDocument()
    expect(screen.queryByText(/Open Food Facts/)).not.toBeInTheDocument()
  })

  it('shows the service message on a 503 and lets the user enter the food by hand', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new ApiError(503, 'Unavailable'))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await scanByTyping('12345678')
    expect(await screen.findByRole('alert')).toHaveTextContent(/not answering right now/)
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enter the food by hand' }))
    expect(screen.getByLabelText('Barcode (optional)')).toHaveValue('12345678')
  })

  it('looks a code up once when it is submitted again while its lookup is still running', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    const lookup = vi.spyOn(nutritionApi, 'foodByBarcode').mockReturnValue(deferred<Food>().promise)
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await scanByTyping('5000112637922')
    expect(screen.getByText('Looking up 5000112637922…')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }))
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('drops a lookup that answers after the user moved on to another way of adding', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    const slow = deferred<Food>()
    vi.spyOn(nutritionApi, 'foodByBarcode').mockReturnValue(slow.promise)
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await scanByTyping('5000112637922')
    await userEvent.click(screen.getByRole('button', { name: 'Create food' }))
    await userEvent.type(screen.getByLabelText('Name'), 'My soup')
    await act(async () => slow.resolve(food()))

    expect(screen.queryByRole('heading', { name: 'Granola' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('My soup')
  })

  it('drops a failed lookup that answers after the user moved on', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    const slow = deferred<Food>()
    vi.spyOn(nutritionApi, 'foodByBarcode').mockReturnValue(slow.promise)
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await scanByTyping('12345678')
    await userEvent.click(screen.getByRole('button', { name: 'Create food' }))
    await userEvent.type(screen.getByLabelText('Name'), 'My soup')
    await act(async () => slow.reject(new ApiError(404, 'Not found')))

    expect(screen.queryByText(/We couldn't find this product/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('My soup')
    expect(screen.getByLabelText('Barcode (optional)')).toHaveValue('')
  })

  it('offers to fix an incomplete product as the user’s own food', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    vi.spyOn(nutritionApi, 'foodByBarcode').mockResolvedValue(
      food({ complete: false, per_100: nutrients({ energy_kcal: 450, carbs_g: 60.123 }) }),
    )
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)
    await scanByTyping('5000112637922')

    expect(await screen.findByText(/missing protein, fat/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fix and save as my food' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Granola')
    expect(screen.getByLabelText('Brand (optional)')).toHaveValue('Crunchy Co')
    expect(screen.getByLabelText('Barcode (optional)')).toHaveValue('5000112637922')
    expect(screen.getByLabelText('Calories (kcal)')).toHaveValue('450')
    expect(screen.getByLabelText('Carbs (g), optional')).toHaveValue('60.12')
    expect(screen.getByLabelText('Protein (g), optional')).toHaveValue('')
  })

  it('lists recent foods, then searches as the user types', async () => {
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockImplementation(async (q = '') => (q ? [food({ id: 3, name: 'Skyr', brand: null, source: 'custom', is_custom: true })] : [food()]))
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    expect(await screen.findByText('Recent foods')).toBeInTheDocument()
    expect(await screen.findByText('Granola')).toBeInTheDocument()
    expect(search).toHaveBeenCalledWith('', 20, 'all')

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'sky')
    expect(await screen.findByText('Skyr')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('sky', 20, 'all')
    expect(search).not.toHaveBeenCalledWith('s', 20, 'all') // debounced
    await userEvent.click(screen.getByText('Skyr'))
    expect(screen.getByRole('heading', { name: 'Skyr' })).toBeInTheDocument()
  })

  it('offers to create a food when nothing matches', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)
    expect(await screen.findByText(/No recent foods yet/)).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'zz')
    await userEvent.click(await screen.findByRole('button', { name: 'Create “zz”' }))
    expect(screen.getByLabelText('Name')).toHaveValue('zz')
  })

  it('searches in the scope the user picks', async () => {
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockImplementation(async (_q, _limit, scope = 'all') =>
        scope === 'recipes' ? [food({ id: 30, source: 'recipe', name: 'Overnight oats', brand: null, recipe_id: 3 })] : [food()],
      )
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)
    await screen.findByText('Recent foods')

    await userEvent.click(screen.getByRole('button', { name: 'Recipes' }))
    const recipes = await screen.findByRole('list', { name: 'Recipes' })
    expect(search).toHaveBeenLastCalledWith('', 100, 'recipes')
    expect(within(recipes).getByText('Recipe')).toBeInTheDocument()

    await userEvent.click(within(recipes).getByText('Overnight oats'))
    expect(screen.getByRole('heading', { name: 'Overnight oats' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit recipe' })).toHaveAttribute('href', '/nutrition/recipes/3')
  })

  it('stars a food in the results without picking it, and shows it starred on the portion step', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue(food({ is_saved: true }))
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Save Granola, Crunchy Co' }))
    expect(save).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('heading', { name: 'Granola' })).not.toBeInTheDocument() // still on the results
    expect(await screen.findByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByText('Granola'))
    expect(screen.getByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows a food as starred on the portion step when it was picked before the star was confirmed', async () => {
    const saving = deferred<Food>()
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(saving.promise)
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Save Granola, Crunchy Co' }))
    // The API has not answered yet when the row is picked.
    await userEvent.click(screen.getByText('Granola'))
    expect(screen.getByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')

    await act(async () => saving.resolve(food({ is_saved: true })))
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('takes the star back on the portion step when the API refuses it after the food was picked', async () => {
    const saving = deferred<Food>()
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food()])
    vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(saving.promise)
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Save Granola, Crunchy Co' }))
    await userEvent.click(screen.getByText('Granola'))
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toBeInTheDocument()

    await act(async () => saving.reject(new ApiError(500, 'Server exploded')))
    expect(screen.getByRole('button', { name: 'Save Granola, Crunchy Co' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('remembers a star given on the portion step across the fix form', async () => {
    const incomplete = food({ complete: false, per_100: nutrients({ energy_kcal: 450, carbs_g: 60 }) })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([incomplete])
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue({ ...incomplete, is_saved: true })
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    await userEvent.click(await screen.findByText('Granola'))
    await userEvent.click(screen.getByRole('button', { name: 'Save Granola, Crunchy Co' }))
    expect(save).toHaveBeenCalledExactlyOnceWith(7)
    expect(await screen.findByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')

    // To the form that saves a copy, and back without saving one.
    await userEvent.click(screen.getByRole('button', { name: 'Fix and save as my food' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    // Still starred: one more tap must not ask the API to save it a second time.
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('remembers a star that is confirmed while the fix form is open', async () => {
    const incomplete = food({ complete: false, per_100: nutrients({ energy_kcal: 450, carbs_g: 60 }) })
    const saving = deferred<Food>()
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([incomplete])
    vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(saving.promise)
    renderAt(`/nutrition/add?meal=breakfast&date=${DATE}`)

    await userEvent.click(await screen.findByText('Granola'))
    await userEvent.click(screen.getByRole('button', { name: 'Save Granola, Crunchy Co' }))
    await userEvent.click(screen.getByRole('button', { name: 'Fix and save as my food' }))
    await act(async () => saving.resolve({ ...incomplete, is_saved: true }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('Food library', () => {
  const custom = (overrides: Partial<Food> = {}) =>
    food({ id: 12, source: 'custom', is_custom: true, barcode: null, name: 'Home-made hummus', brand: null, ...overrides })

  it('opens on the saved foods', async () => {
    const search = vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food({ is_saved: true })])
    renderAt('/nutrition/library')

    expect(screen.getByRole('heading', { name: 'Food library' })).toBeInTheDocument()
    expect(within(await screen.findByRole('list', { name: 'Saved foods' })).getByText('Granola')).toBeInTheDocument()
    expect(search).toHaveBeenCalledExactlyOnceWith('', 100, 'saved')
  })

  it('shows the user’s own foods on the My foods tab', async () => {
    const search = vi
      .spyOn(nutritionApi, 'searchFoods')
      .mockImplementation(async (_q, _limit, scope = 'all') => (scope === 'custom' ? [custom()] : [food({ is_saved: true })]))
    renderAt('/nutrition/library')
    await screen.findByRole('list', { name: 'Saved foods' })

    await userEvent.click(within(screen.getByRole('group', { name: 'Library section' })).getByRole('button', { name: 'My foods' }))
    expect(within(await screen.findByRole('list', { name: 'My foods' })).getByText('Home-made hummus')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('', 100, 'custom')
    expect(screen.getByRole('button', { name: 'New food' })).toBeInTheDocument()
  })

  it('logs a saved food from the library to today, and Back then returns to the library, not the add screen', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food({ is_saved: true })])
    const load = vi.spyOn(nutritionApi, 'food').mockResolvedValue(food({ is_saved: true }))
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(entry())
    vi.spyOn(nutritionApi, 'day').mockResolvedValue(day([]))
    renderAfterHome('/nutrition/library')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Granola, Crunchy Co' }))
    // Straight on the portion step: the food is chosen and still shown as starred.
    expect(screen.getByRole('heading', { name: 'Add food' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledExactlyOnceWith(7)
    // With the food chosen there is nothing to choose a way of adding for.
    expect(screen.queryByRole('group', { name: 'How to add' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('202.5')

    await userEvent.click(screen.getByRole('button', { name: /^Add to / }))
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ food_id: 7, eaten_on: todayIso(), quantity: 1, unit: 'serving' }))
    expect(await screen.findByRole('heading', { name: 'Food' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Food library' })).toBeInTheDocument()
  })

  it('does not offer to add a food from the library before it has been loaded again', async () => {
    const loading = deferred<Food>()
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food({ is_saved: true })])
    vi.spyOn(nutritionApi, 'food').mockReturnValue(loading.promise)
    renderAfterHome('/nutrition/library')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Granola, Crunchy Co' }))
    expect(screen.getByRole('heading', { name: 'Add food' })).toBeInTheDocument()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    // What the library handed over can be old: nothing of it can be logged.
    expect(screen.queryByRole('button', { name: /^Add to / })).not.toBeInTheDocument()
    expect(screen.queryByTestId('portion-kcal')).not.toBeInTheDocument()

    // The food as it is now: 300 kcal per 100 g, so 135 kcal in a 45 g serving.
    await act(async () => loading.resolve(food({ is_saved: true, per_100: nutrients({ energy_kcal: 300 }) })))
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('135')
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  })

  it('says so when a food opened from the library no longer exists, and lets the user choose another', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food({ is_saved: true })])
    vi.spyOn(nutritionApi, 'food').mockRejectedValue(new ApiError(404, 'Food not found'))
    renderAfterHome('/nutrition/library')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Granola, Crunchy Co' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Granola no longer exists. It may have been deleted.')
    expect(screen.queryByRole('button', { name: /^Add to / })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Choose a different food' }))
    expect(screen.getByRole('searchbox', { name: 'Search foods' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'How to add' })).toBeInTheDocument()
  })

  it('shows why a food opened from the library could not be loaded, and loads it on Try again', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([food({ is_saved: true })])
    const load = vi
      .spyOn(nutritionApi, 'food')
      .mockRejectedValueOnce(new ApiError(500, 'Database is down'))
      .mockResolvedValueOnce(food({ is_saved: true }))
    renderAfterHome('/nutrition/library')

    await userEvent.click(await screen.findByRole('button', { name: 'Log Granola, Crunchy Co' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Database is down')
    // Not a blank screen, and not the old values either.
    expect(screen.getByRole('button', { name: 'Choose a different food' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add to / })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('portion-kcal')).toHaveTextContent('202.5')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('creates a food on the My foods tab without leaving the library', async () => {
    const soup = custom({ id: 13, name: 'Lentil soup' })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValueOnce([]).mockResolvedValueOnce([soup])
    const create = vi.spyOn(nutritionApi, 'createFood').mockResolvedValue(soup)
    renderAfterHome('/nutrition/library?tab=foods')

    await userEvent.click(await screen.findByRole('button', { name: 'New food' }))
    const dialog = screen.getByRole('dialog', { name: 'New food' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lentil soup')
    await userEvent.type(within(dialog).getByLabelText('Calories (kcal)'), '80')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save food' }))

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Lentil soup' }))
    expect(within(await screen.findByRole('list', { name: 'My foods' })).getByText('Lentil soup')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Food library' })).toBeInTheDocument()

    // Saving added nothing to history: one Back leaves the library.
    await userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })
})

describe('Add food with a working camera', () => {
  const SCAN_INTERVAL_MS = 250
  const set = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { value, configurable: true })

  /** A phone camera whose detector reads `codes` from every frame (the barcode stays in view). */
  function cameraSeeing(codes: string[]) {
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }))
    set(navigator, 'mediaDevices', { getUserMedia })
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = async () => codes.map((rawValue) => ({ rawValue }))
      },
    )
    return getUserMedia
  }

  beforeEach(() => {
    set(window, 'isSecureContext', true)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true })
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([])
  })

  afterEach(() => {
    set(navigator, 'mediaDevices', undefined)
    vi.unstubAllGlobals()
  })

  it('does not look a code up again after a failed lookup until the user taps Scan again', async () => {
    const getUserMedia = cameraSeeing(['5000112637922'])
    const lookup = vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new ApiError(503, 'Unavailable'))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await userEvent.click(screen.getByRole('button', { name: 'Scan barcode' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/not answering right now/)
    expect(lookup).toHaveBeenCalledWith('5000112637922')

    // The barcode is still in front of the phone: give a live camera time to read it a few more times.
    await act(() => new Promise((resolve) => setTimeout(resolve, 3 * SCAN_INTERVAL_MS)))
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('Camera preview')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/not answering right now/)

    await userEvent.click(screen.getByRole('button', { name: 'Scan again' }))
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2))
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  it('stays paused after a network error and keeps the typed barcode', async () => {
    const getUserMedia = cameraSeeing([])
    const lookup = vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new TypeError('Failed to fetch'))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await userEvent.click(screen.getByRole('button', { name: 'Scan barcode' }))
    await screen.findByText('Point the camera at the barcode')
    await userEvent.type(screen.getByLabelText('Type the barcode'), '12345678')
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not look up that barcode')
    expect(screen.getByLabelText('Type the barcode')).toHaveValue('12345678')
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Camera preview')).not.toBeInTheDocument()
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('comes back from the create form paused, not to a live camera that reads the code again', async () => {
    const getUserMedia = cameraSeeing(['12345678'])
    const lookup = vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new ApiError(404, 'Not found'))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await userEvent.click(screen.getByRole('button', { name: 'Scan barcode' }))
    expect(await screen.findByText(/Enter it from the label/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't find this product (12345678).")
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeInTheDocument()
    await act(() => new Promise((resolve) => setTimeout(resolve, 3 * SCAN_INTERVAL_MS)))
    expect(screen.queryByText(/Enter it from the label/)).not.toBeInTheDocument()
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('keeps the typed barcode across the create form', async () => {
    cameraSeeing([])
    vi.spyOn(nutritionApi, 'foodByBarcode').mockRejectedValue(new ApiError(404, 'Not found'))
    renderAt(`/nutrition/add?meal=snack&date=${DATE}`)

    await userEvent.click(screen.getByRole('button', { name: 'Scan barcode' }))
    await userEvent.type(screen.getByLabelText('Type the barcode'), '12345678')
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }))
    await screen.findByText(/Enter it from the label/)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByLabelText('Type the barcode')).toHaveValue('12345678')
  })
})
