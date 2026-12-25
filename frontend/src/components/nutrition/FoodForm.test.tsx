import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { nutritionApi } from '../../services/nutrition'
import type { Food } from '../../types/nutrition'
import { FoodForm } from './FoodForm'
import { initialFoodValues, validateFood } from './foodValues'

describe('FoodForm', () => {
  it('shows validation messages and does not save', async () => {
    const create = vi.spyOn(nutritionApi, 'createFood')
    render(<FoodForm initial={initialFoodValues()} onSaved={vi.fn()} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Barcode (optional)'), '12ab')
    await userEvent.type(screen.getByLabelText('Protein (g), optional'), '150')
    await userEvent.click(screen.getByRole('button', { name: 'Save food' }))

    expect(screen.getByText('Enter a name.')).toBeInTheDocument()
    expect(screen.getByText('A barcode is 6 to 14 digits.')).toBeInTheDocument()
    expect(screen.getByText('Enter the calories per 100.')).toBeInTheDocument()
    expect(screen.getByText('Enter a number from 0 to 100.')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
    expect(create).not.toHaveBeenCalled()
  })

  it('posts the food with numbers and nulls for blanks', async () => {
    const saved = { id: 9 } as Food
    const create = vi.spyOn(nutritionApi, 'createFood').mockResolvedValue(saved)
    const onSaved = vi.fn()
    render(<FoodForm initial={initialFoodValues(null, '12345678')} onSaved={onSaved} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Name'), ' Protein bar ')
    await userEvent.click(screen.getByRole('button', { name: '100 g' }))
    await userEvent.type(screen.getByLabelText('Serving size (g, optional)'), '45')
    await userEvent.type(screen.getByLabelText('Calories (kcal)'), '380')
    await userEvent.type(screen.getByLabelText('Protein (g), optional'), '33,3')
    await userEvent.click(screen.getByRole('button', { name: 'Save food' }))

    expect(create).toHaveBeenCalledWith({
      name: 'Protein bar',
      brand: null,
      barcode: '12345678',
      basis: 'g',
      serving_size: 45,
      serving_label: null,
      per_100: { energy_kcal: 380, protein_g: 33.3 },
    })
    expect(onSaved).toHaveBeenCalledWith(saved)
  })

  it('checks that macros fit in 100 g and sugar fits in carbs', () => {
    const values = initialFoodValues()
    values.name = 'Odd'
    values.per_100 = { ...values.per_100, energy_kcal: '500', protein_g: '50', carbs_g: '40', fat_g: '20', sugar_g: '45' }
    const { errors, body } = validateFood(values)
    expect(body).toBeUndefined()
    expect(errors.macros).toMatch(/more than 100 g/)
    expect(errors.sugar_g).toBe('Sugar cannot be more than carbs.')
  })
})
