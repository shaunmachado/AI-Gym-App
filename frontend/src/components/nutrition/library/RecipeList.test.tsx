import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeFood, makeNutrients, makeRecipe } from '../../../test/nutritionFixtures'
import type { Recipe } from '../../../types/nutrition'
import { RecipeList } from './RecipeList'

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
    <MemoryRouter initialEntries={['/nutrition/library?tab=recipes']}>
      <Routes>
        <Route path="/nutrition/library" element={<RecipeList />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

const chili = makeRecipe({
  id: 5,
  name: 'Chili',
  servings: 1,
  per_serving: makeNutrients({ energy_kcal: 512.4, protein_g: 31.25, carbs_g: 40, fat_g: 22.5 }),
  food: makeFood({ id: 50, source: 'recipe', barcode: null, name: 'Chili', brand: null, serving_label: '1 serving', recipe_id: 5 }),
})

describe('Recipe list', () => {
  it('shows each recipe with its servings and the calories and macros of one serving', async () => {
    const load = vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([chili, makeRecipe()])
    renderList()

    const rows = within(await screen.findByRole('list', { name: 'Recipes' })).getAllByRole('listitem')
    expect(load).toHaveBeenCalledTimes(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Chili')).toBeInTheDocument()
    expect(within(rows[0]).getByText('1 serving · 512 kcal per serving')).toBeInTheDocument()
    expect(within(rows[0]).getByText('P 31.3 · C 40 · F 22.5')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Overnight oats')).toBeInTheDocument()
    expect(within(rows[1]).getByText('2 servings · 225 kcal per serving')).toBeInTheDocument()
    expect(within(rows[1]).getByText('P 5 · C 30 · F 9')).toBeInTheDocument()

    expect(screen.getByRole('link', { name: /Overnight oats/ })).toHaveAttribute('href', '/nutrition/recipes/3')
    expect(screen.getByRole('link', { name: 'New recipe' })).toHaveAttribute('href', '/nutrition/recipes/new')
  })

  it('opens a recipe’s editor and tells it that it was opened from the list', async () => {
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([makeRecipe()])
    renderList()

    await userEvent.click(await screen.findByRole('link', { name: /Overnight oats/ }))
    expect(screen.getByTestId('location')).toHaveTextContent('/nutrition/recipes/3')
    expect(screen.getByTestId('state')).toHaveTextContent('{"fromLibrary":true}')
  })

  it('logs a recipe by opening the Add food screen on the recipe’s food', async () => {
    const recipe = makeRecipe()
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([chili, recipe])
    renderList()

    await userEvent.click(await screen.findByRole('button', { name: 'Log Overnight oats' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/nutrition/add')
    expect(JSON.parse(screen.getByTestId('state').textContent ?? '')).toEqual({ food: recipe.food })
  })

  it('explains what a recipe is for when there are none, and offers to make one', async () => {
    vi.spyOn(nutritionApi, 'recipes').mockResolvedValue([])
    renderList()

    expect(await screen.findByText(/No recipes yet\. A recipe turns the ingredients of a dish you cook into one food/)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'New recipe' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/nutrition/recipes/new')
    expect(screen.getByTestId('state')).toHaveTextContent('{"fromLibrary":true}')
  })

  it('shows Loading… until the recipes arrive', async () => {
    let resolve!: (recipes: Recipe[]) => void
    vi.spyOn(nutritionApi, 'recipes').mockReturnValue(new Promise((res) => (resolve = res)))
    renderList()

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText(/No recipes yet/)).not.toBeInTheDocument()
    await act(async () => resolve([makeRecipe()]))
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(screen.getByText('Overnight oats')).toBeInTheDocument()
  })

  it('shows the API’s message when the recipes cannot be loaded', async () => {
    vi.spyOn(nutritionApi, 'recipes').mockRejectedValue(new ApiError(500, 'Server exploded'))
    renderList()
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.queryByText(/No recipes yet/)).not.toBeInTheDocument()
  })
})
