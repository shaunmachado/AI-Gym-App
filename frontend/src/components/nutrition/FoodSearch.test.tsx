import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import { makeCustomFood, makeFood, makeRecipe } from '../../test/nutritionFixtures'
import type { Food, FoodScope } from '../../types/nutrition'
import { FoodSearch } from './FoodSearch'

const granola = makeFood()
const hummus = makeCustomFood()
const oats = makeRecipe().food

/** A promise the test settles when it chooses, for a request that is still in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** An API that keeps one list of foods per scope. */
function searchByScope(lists: Partial<Record<FoodScope, Food[]>>) {
  return vi.spyOn(nutritionApi, 'searchFoods').mockImplementation(async (_query, _limit, scope = 'all') => lists[scope] ?? [])
}

function renderSearch(props: Partial<Parameters<typeof FoodSearch>[0]> = {}) {
  const onPick = vi.fn()
  const onCreate = vi.fn()
  render(<FoodSearch onPick={onPick} onCreate={onCreate} {...props} />)
  return { onPick, onCreate }
}

const scopeButton = (name: string) => within(screen.getByRole('group', { name: 'Search in' })).getByRole('button', { name })

describe('FoodSearch', () => {
  it('starts on All with the recent foods', async () => {
    const search = searchByScope({ all: [granola] })
    renderSearch()

    const list = await screen.findByRole('list', { name: 'Recent foods' })
    expect(within(list).getByText('Granola')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent foods' })).toBeInTheDocument()
    expect(scopeButton('All')).toHaveAttribute('aria-pressed', 'true')
    expect(search).toHaveBeenCalledExactlyOnceWith('', 20, 'all')
  })

  it('lists everything in the scope that is chosen and says what is shown', async () => {
    const search = searchByScope({ all: [granola], saved: [makeFood({ is_saved: true })], custom: [hummus], recipes: [oats] })
    renderSearch()
    await screen.findByRole('list', { name: 'Recent foods' })

    await userEvent.click(scopeButton('Saved'))
    expect(within(await screen.findByRole('list', { name: 'Saved foods' })).getByText('Granola')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('', 100, 'saved')
    expect(scopeButton('Saved')).toHaveAttribute('aria-pressed', 'true')
    expect(scopeButton('All')).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(scopeButton('My foods'))
    expect(within(await screen.findByRole('list', { name: 'My foods' })).getByText('Home-made hummus')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('', 100, 'custom')

    await userEvent.click(scopeButton('Recipes'))
    expect(within(await screen.findByRole('list', { name: 'Recipes' })).getByText('Overnight oats')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('', 100, 'recipes')

    await userEvent.click(scopeButton('All'))
    expect(await screen.findByRole('list', { name: 'Recent foods' })).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('', 20, 'all')
  })

  it('searches inside the chosen scope, and a new scope asks again with the same words', async () => {
    const search = searchByScope({ all: [granola], recipes: [oats] })
    renderSearch()

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'oat')
    await waitFor(() => expect(search).toHaveBeenLastCalledWith('oat', 20, 'all'))
    expect(await screen.findByRole('list', { name: 'Results' })).toBeInTheDocument()
    expect(search).not.toHaveBeenCalledWith('o', 20, 'all') // debounced

    await userEvent.click(scopeButton('Recipes'))
    expect(within(await screen.findByRole('list', { name: 'Results in recipes' })).getByText('Overnight oats')).toBeInTheDocument()
    expect(search).toHaveBeenLastCalledWith('oat', 100, 'recipes')
  })

  it('says what is empty in each scope', async () => {
    searchByScope({})
    renderSearch()
    expect(await screen.findByText('No recent foods yet. Scan a barcode or search to add one.')).toBeInTheDocument()

    await userEvent.click(scopeButton('Saved'))
    expect(await screen.findByText('No saved foods yet. Tap the star next to a food to save it.')).toBeInTheDocument()
    await userEvent.click(scopeButton('My foods'))
    expect(await screen.findByText('You have not entered any foods of your own yet.')).toBeInTheDocument()
    await userEvent.click(scopeButton('Recipes'))
    expect(await screen.findByText('You have no recipes yet. Make one in the food library.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('offers to create a food where a new food would be listed, not among saved foods or recipes', async () => {
    searchByScope({})
    const { onCreate } = renderSearch()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'zz')
    expect(await screen.findByText('No foods match “zz”.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create “zz”' })).toBeInTheDocument()

    await userEvent.click(scopeButton('Saved'))
    expect(await screen.findByText('No saved foods match “zz”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create “zz”' })).not.toBeInTheDocument()

    await userEvent.click(scopeButton('Recipes'))
    expect(await screen.findByText('No recipes match “zz”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create “zz”' })).not.toBeInTheDocument()

    await userEvent.click(scopeButton('My foods'))
    expect(await screen.findByText('None of your own foods match “zz”.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Create “zz”' }))
    expect(onCreate).toHaveBeenCalledExactlyOnceWith('zz')
  })

  it('hides the create offer when the caller cannot create', async () => {
    searchByScope({})
    renderSearch({ onCreate: undefined })
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'zz')
    expect(await screen.findByText('No foods match “zz”.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Create/ })).not.toBeInTheDocument()
  })

  it('labels own foods and recipes, and shows whether each food is starred', async () => {
    searchByScope({ all: [makeFood({ is_saved: true }), hummus, oats] })
    renderSearch()

    const [first, second, third] = within(await screen.findByRole('list', { name: 'Recent foods' })).getAllByRole('listitem')
    expect(within(first).getByText('Crunchy Co')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(second).getByText('My food')).toBeInTheDocument()
    expect(within(second).getByRole('button', { name: 'Save Home-made hummus' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(third).getByText('Recipe')).toBeInTheDocument()
    expect(within(third).queryByText('My food')).not.toBeInTheDocument()
    expect(within(third).getByRole('button', { name: 'Save Overnight oats' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('tells two results with the same name and brand apart by their row, and leaves the other results as they are', async () => {
    // Same name, no brand and the same calories: nothing on the row tells them apart.
    const first = makeCustomFood({ id: 21, name: 'Greek yogurt' })
    const second = makeCustomFood({ id: 22, name: 'Greek yogurt' })
    searchByScope({ all: [first, granola, second] })
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue({ ...second, is_saved: true })
    const { onPick } = renderSearch()

    const rows = within(await screen.findByRole('list', { name: 'Recent foods' })).getAllByRole('listitem')
    const buttons = rows.map((row) => within(row).getAllByRole('button'))
    // The star of each row.
    expect(buttons.map(([, star]) => star.getAttribute('aria-label'))).toEqual([
      'Save Greek yogurt, row 1',
      'Save Granola, Crunchy Co',
      'Save Greek yogurt, row 3',
    ])
    // The button that picks the row says what the row shows, and for the two that show the same, which row it is.
    const [pickFirst, pickGranola, pickSecond] = buttons.map(([pick]) => pick)
    expect(pickFirst).toHaveAccessibleName(/^Greek yogurt.*450 kcal.*, row 1$/)
    expect(pickSecond).toHaveAccessibleName(/^Greek yogurt.*450 kcal.*, row 3$/)
    expect(pickGranola).toHaveAccessibleName(/^Granola.*450 kcal/)
    expect(pickGranola).not.toHaveAccessibleName(/row/)
    // The row number is for screen readers only.
    expect(within(rows[2]).getByText(', row 3')).toHaveClass('sr-only')
    expect(within(rows[1]).queryByText(/row/)).not.toBeInTheDocument()

    await userEvent.click(within(rows[2]).getByRole('button', { name: 'Save Greek yogurt, row 3' }))
    expect(save).toHaveBeenCalledExactlyOnceWith(22)
    expect(await within(rows[2]).findByRole('button', { name: 'Remove Greek yogurt, row 3 from saved' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(rows[2]).getByText('Greek yogurt'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith({ ...second, is_saved: true })
  })

  it('stars a result without picking it, and never puts the star inside the pick button', async () => {
    searchByScope({ all: [granola] })
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue(makeFood({ is_saved: true }))
    const { onPick } = renderSearch()

    const star = await screen.findByRole('button', { name: 'Save Granola, Crunchy Co' })
    expect(star.parentElement?.closest('button')).toBeNull()
    await userEvent.click(star)

    expect(save).toHaveBeenCalledWith(7)
    expect(onPick).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')

    // Picking it afterwards hands the food over as it is now: starred.
    await userEvent.click(screen.getByText('Granola'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith({ ...granola, is_saved: true })
  })

  it('shows a star at once, so a food picked before the API answers is picked as starred, and takes it back when refused', async () => {
    searchByScope({ all: [granola] })
    let refuse!: (error: unknown) => void
    vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(new Promise<Food>((_, reject) => (refuse = reject)))
    const onStar = vi.fn()
    const { onPick } = renderSearch({ onStar })

    await userEvent.click(await screen.findByRole('button', { name: 'Save Granola, Crunchy Co' }))
    expect(onStar).toHaveBeenLastCalledWith(7, true)
    // The API has not answered yet: the row is already the starred food.
    await userEvent.click(screen.getByText('Granola'))
    expect(onPick).toHaveBeenLastCalledWith({ ...granola, is_saved: true })

    await act(async () => refuse(new ApiError(500, 'Server exploded')))
    expect(onStar).toHaveBeenLastCalledWith(7, false)
    expect(screen.getByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.getByRole('button', { name: 'Save Granola, Crunchy Co' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByText('Granola'))
    expect(onPick).toHaveBeenLastCalledWith(granola)
  })

  it('picks a food, and leaves the excluded food out', async () => {
    searchByScope({ all: [granola, hummus] })
    const { onPick } = renderSearch({ excludeFoodId: hummus.id })

    await userEvent.click(await screen.findByText('Granola'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(granola)
    expect(screen.queryByText('Home-made hummus')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('says that the recipe being edited is left out, not that there are no recipes', async () => {
    searchByScope({ all: [oats], recipes: [oats] })
    renderSearch({ excludeFoodId: oats.id })
    const onlyItself = 'The only food here is the recipe you are editing. A recipe cannot be an ingredient of itself.'

    await userEvent.click(scopeButton('Recipes'))
    expect(await screen.findByText(onlyItself)).toBeInTheDocument()
    // The user has a recipe, the one on screen: "You have no recipes yet" would be wrong.
    expect(screen.queryByText('You have no recipes yet. Make one in the food library.')).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()

    // Searching for it by name finds it, and it is still left out: "no recipes match" would be wrong too.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search foods' }), 'oats')
    await waitFor(() => expect(nutritionApi.searchFoods).toHaveBeenLastCalledWith('oats', 100, 'recipes'))
    expect(await screen.findByText(onlyItself)).toBeInTheDocument()
    expect(screen.queryByText('No recipes match “oats”.')).not.toBeInTheDocument()

    // A scope that has nothing at all keeps its own words.
    await userEvent.click(scopeButton('My foods'))
    expect(await screen.findByText('None of your own foods match “oats”.')).toBeInTheDocument()
    expect(screen.queryByText(onlyItself)).not.toBeInTheDocument()
  })

  it('drops an answer that arrives after the scope changed', async () => {
    const slow = deferred<Food[]>()
    vi.spyOn(nutritionApi, 'searchFoods').mockImplementation((_query, _limit, scope = 'all') =>
      scope === 'all' ? slow.promise : Promise.resolve([hummus]),
    )
    renderSearch()

    await userEvent.click(scopeButton('My foods'))
    expect(await screen.findByText('Home-made hummus')).toBeInTheDocument()
    await act(async () => slow.resolve([granola]))

    expect(screen.queryByText('Granola')).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'My foods' })).toBeInTheDocument()
  })

  it('shows the API message when the search fails', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockRejectedValue(new ApiError(500, 'Search is down'))
    renderSearch()
    expect(await screen.findByRole('alert')).toHaveTextContent('Search is down')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})
