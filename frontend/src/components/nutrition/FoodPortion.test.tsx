import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { nutritionApi } from '../../services/nutrition'
import { makeEntry, makeFood, makeNutrients, makeRecipe } from '../../test/nutritionFixtures'
import type { Food } from '../../types/nutrition'
import { FoodPortion } from './FoodPortion'

const DATE = '2026-12-20'

function renderPortion(food: Food) {
  const onLogged = vi.fn()
  const onFix = vi.fn()
  render(
    <MemoryRouter>
      <FoodPortion food={food} date={DATE} initialMeal="lunch" onLogged={onLogged} onFix={onFix} />
    </MemoryRouter>,
  )
  return { onLogged, onFix }
}

describe('FoodPortion', () => {
  it('has a star by the name that saves the food without logging it', async () => {
    const save = vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue(makeFood({ is_saved: true }))
    const add = vi.spyOn(nutritionApi, 'addEntry')
    const { onLogged } = renderPortion(makeFood())

    expect(screen.getByRole('heading', { name: 'Granola' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save Granola, Crunchy Co' }))

    expect(save).toHaveBeenCalledWith(7)
    expect(await screen.findByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(add).not.toHaveBeenCalled()
    expect(onLogged).not.toHaveBeenCalled()
  })

  it('shows a starred food as starred and takes the star off', async () => {
    const unsave = vi.spyOn(nutritionApi, 'unsaveFood').mockResolvedValue(undefined)
    renderPortion(makeFood({ is_saved: true }))

    const star = screen.getByRole('button', { name: 'Remove Granola, Crunchy Co from saved' })
    expect(star).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(star)
    expect(unsave).toHaveBeenCalledWith(7)
  })

  it('marks a recipe and links to its editor', () => {
    renderPortion(makeRecipe().food)

    expect(screen.getByRole('heading', { name: 'Overnight oats' })).toBeInTheDocument()
    expect(screen.getByText('Recipe')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit recipe' })).toHaveAttribute('href', '/nutrition/recipes/3')
  })

  it('has no recipe label or link for a product', () => {
    renderPortion(makeFood())
    expect(screen.queryByText('Recipe')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit recipe' })).not.toBeInTheDocument()
  })

  it('does not offer to fix an incomplete recipe as a food of its own', () => {
    renderPortion({ ...makeRecipe().food, complete: false, per_100: makeNutrients({ energy_kcal: 450 }) })

    expect(screen.getByRole('status')).toHaveTextContent('This recipe is missing protein, carbs, fat.')
    expect(screen.queryByRole('button', { name: 'Fix and save as my food' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit recipe' })).toBeInTheDocument()
  })

  it('still offers the fix for an incomplete product', async () => {
    const { onFix } = renderPortion(makeFood({ complete: false, per_100: makeNutrients({ energy_kcal: 450 }) }))

    expect(screen.getByRole('status')).toHaveTextContent('This product is missing protein, carbs, fat.')
    await userEvent.click(screen.getByRole('button', { name: 'Fix and save as my food' }))
    expect(onFix).toHaveBeenCalledTimes(1)
  })

  it('logs a recipe by the serving', async () => {
    const add = vi.spyOn(nutritionApi, 'addEntry').mockResolvedValue(makeEntry())
    const { onLogged } = renderPortion(makeRecipe().food)

    // One serving of 50 g at 450 kcal per 100 g.
    expect(screen.getByTestId('portion-kcal')).toHaveTextContent('225')
    await userEvent.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(add).toHaveBeenCalledWith({ food_id: 30, eaten_on: DATE, meal: 'lunch', quantity: 1, unit: 'serving' })
    expect(onLogged).toHaveBeenCalledTimes(1)
  })
})
