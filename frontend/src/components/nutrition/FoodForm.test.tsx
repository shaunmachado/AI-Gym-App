import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import { makeCustomFood, makeNutrients } from '../../test/nutritionFixtures'
import type { Food } from '../../types/nutrition'
import { FoodForm } from './FoodForm'
import { foodUpdate, initialFoodValues, validateFood } from './foodValues'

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

  it('says next to the button that nothing was saved, and moves the focus to the first field that failed', async () => {
    const create = vi.spyOn(nutritionApi, 'createFood')
    render(<FoodForm initial={initialFoodValues()} onSaved={vi.fn()} onCancel={vi.fn()} />)
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Save food' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Protein bar')
    await userEvent.type(screen.getByLabelText('Barcode (optional)'), '12ab')
    await save()

    // On a phone the fields that failed are above the button, off the screen: the summary is announced and names them.
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Check: barcode, calories.')
    expect(screen.getByLabelText('Barcode (optional)')).toHaveFocus()
    expect(screen.getByLabelText('Barcode (optional)')).toHaveAccessibleDescription('A barcode is 6 to 14 digits.')
    expect(create).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText('Barcode (optional)'))
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Check: calories.')
    expect(screen.getByLabelText('Calories (kcal)')).toHaveFocus()

    // The same field fails again: the focus goes back to it from wherever it was.
    screen.getByLabelText('Name').focus()
    await save()
    expect(screen.getByLabelText('Calories (kcal)')).toHaveFocus()
    expect(create).not.toHaveBeenCalled()
  })

  it('ties the message about protein, carbs and fat to those three fields', async () => {
    const create = vi.spyOn(nutritionApi, 'createFood')
    render(<FoodForm initial={initialFoodValues()} onSaved={vi.fn()} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Name'), 'Odd')
    await userEvent.type(screen.getByLabelText('Calories (kcal)'), '500')
    await userEvent.type(screen.getByLabelText('Protein (g), optional'), '50')
    await userEvent.type(screen.getByLabelText('Carbs (g), optional'), '40')
    await userEvent.type(screen.getByLabelText('Fat (g), optional'), '20')
    await userEvent.click(screen.getByRole('button', { name: 'Save food' }))

    for (const label of ['Protein (g), optional', 'Carbs (g), optional', 'Fat (g), optional']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription('Protein, carbs and fat add up to more than 100 g per 100 g.')
    }
    expect(screen.getByLabelText('Calories (kcal)')).toHaveAttribute('aria-invalid', 'false')
    expect(screen.getByLabelText('Protein (g), optional')).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Check: protein, carbs and fat together.')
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

describe('FoodForm editing a food', () => {
  const hummus = makeCustomFood({
    brand: 'Deli corner',
    barcode: '12345678',
    serving_size: 30,
    serving_label: '2 tbsp',
    per_100: makeNutrients({ energy_kcal: 166, protein_g: 8, carbs_g: 14, fat_g: 9.6, fiber_g: 6 }),
  })

  function renderEdit(food = hummus) {
    const onSaved = vi.fn()
    render(<FoodForm initial={initialFoodValues(food)} editing={food} onSaved={onSaved} onCancel={vi.fn()} />)
    return { onSaved }
  }

  it('starts from the food and says that it saves changes', () => {
    renderEdit()
    expect(screen.getByLabelText('Name')).toHaveValue('Home-made hummus')
    expect(screen.getByLabelText('Brand (optional)')).toHaveValue('Deli corner')
    expect(screen.getByLabelText('Serving size (g, optional)')).toHaveValue('30')
    expect(screen.getByLabelText('Fat (g), optional')).toHaveValue('9.6')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save food' })).not.toBeInTheDocument()
  })

  it('saves through updateFood and sends null for every field that was cleared', async () => {
    const saved = makeCustomFood({ name: 'Hummus' })
    const update = vi.spyOn(nutritionApi, 'updateFood').mockResolvedValue(saved)
    const create = vi.spyOn(nutritionApi, 'createFood')
    const { onSaved } = renderEdit()

    await userEvent.clear(screen.getByLabelText('Name'))
    await userEvent.type(screen.getByLabelText('Name'), 'Hummus')
    await userEvent.clear(screen.getByLabelText('Brand (optional)'))
    await userEvent.clear(screen.getByLabelText('Barcode (optional)'))
    await userEvent.clear(screen.getByLabelText('Serving size (g, optional)'))
    await userEvent.clear(screen.getByLabelText('Serving name (optional)'))
    await userEvent.clear(screen.getByLabelText('Fiber (g), optional'))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    // Left out, a field would keep its old value on the server, and per_100 replaces the whole label.
    expect(update).toHaveBeenCalledExactlyOnceWith(12, {
      name: 'Hummus',
      brand: null,
      barcode: null,
      basis: 'g',
      serving_size: null,
      serving_label: null,
      per_100: {
        energy_kcal: 166,
        protein_g: 8,
        carbs_g: 14,
        fat_g: 9.6,
        fiber_g: null,
        sugar_g: null,
        saturated_fat_g: null,
        sodium_mg: null,
      },
    })
    expect(create).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved)
  })

  it('sends the fields that were not touched as they are', async () => {
    const update = vi.spyOn(nutritionApi, 'updateFood').mockResolvedValue(hummus)
    renderEdit()
    await userEvent.click(screen.getByRole('button', { name: '100 ml' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(update).toHaveBeenCalledWith(
      12,
      expect.objectContaining({ name: 'Home-made hummus', brand: 'Deli corner', barcode: '12345678', basis: 'ml', serving_size: 30, serving_label: '2 tbsp' }),
    )
  })

  it('does not send a change that fails the checks', async () => {
    const update = vi.spyOn(nutritionApi, 'updateFood')
    renderEdit()
    await userEvent.clear(screen.getByLabelText('Calories (kcal)'))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(screen.getByText('Enter the calories per 100.')).toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
  })

  it('shows that it is saving, cannot be sent twice, and shows the API message when the change is refused', async () => {
    let refuse!: (error: unknown) => void
    const update = vi.spyOn(nutritionApi, 'updateFood').mockReturnValue(new Promise<Food>((_, reject) => (refuse = reject)))
    const { onSaved } = renderEdit()

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const saving = screen.getByRole('button', { name: 'Saving…' })
    expect(saving).toBeDisabled()
    await userEvent.click(saving)
    await userEvent.type(screen.getByLabelText('Name'), '{Enter}')
    expect(update).toHaveBeenCalledTimes(1)

    await act(async () => refuse(new ApiError(409, 'You already have a food with this barcode')))
    expect(screen.getByRole('alert')).toHaveTextContent('You already have a food with this barcode')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('builds a PATCH body that names every nutrient', () => {
    const { body } = validateFood({ ...initialFoodValues(), name: 'Olive oil', per_100: { ...initialFoodValues().per_100, energy_kcal: '884', fat_g: '100' } })
    expect(body).toBeDefined()
    expect(foodUpdate(body!)).toEqual({
      name: 'Olive oil',
      brand: null,
      barcode: null,
      basis: 'g',
      serving_size: null,
      serving_label: null,
      per_100: {
        energy_kcal: 884,
        protein_g: null,
        carbs_g: null,
        fat_g: 100,
        fiber_g: null,
        sugar_g: null,
        saturated_fat_g: null,
        sodium_mg: null,
      },
    })
  })
})
