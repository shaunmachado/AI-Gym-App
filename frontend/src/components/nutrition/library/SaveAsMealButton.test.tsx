import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeEntry, makeFood, makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import type { LogEntry, SavedMeal } from '../../../types/nutrition'
import { SaveAsMealButton } from './SaveAsMealButton'

const DATE = '2026-12-20'

function renderButton(entries: LogEntry[] = [makeEntry()]) {
  render(
    <MemoryRouter>
      <SaveAsMealButton date={DATE} meal="breakfast" mealLabel="Breakfast" entries={entries} />
    </MemoryRouter>,
  )
}

async function openSheet() {
  await userEvent.click(screen.getByRole('button', { name: 'Save as meal: breakfast' }))
  return screen.getByRole('dialog', { name: 'Save breakfast as a meal' })
}

describe('Save as meal', () => {
  it('asks for a name, saves the meal slot of that day and links to the Meals tab', async () => {
    const saved = makeSavedMeal({ name: 'Oats and banana', items: [makePortionItem(), makePortionItem({ id: 2 })] })
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(saved)
    renderButton()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const dialog = await openSheet()
    const name = within(dialog).getByLabelText('Name')
    // Prefilled with what is being saved: the meal slot and the day.
    expect((name as HTMLInputElement).value).toMatch(/^Breakfast, .*20/)
    expect(save).not.toHaveBeenCalled()

    await userEvent.clear(name)
    await userEvent.type(name, '  Oats and banana ')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))

    expect(save).toHaveBeenCalledWith({ name: 'Oats and banana', eaten_on: DATE, meal: 'breakfast' })
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Saved “Oats and banana” with 2 items.')
    expect(within(dialog).getByRole('link', { name: 'See your saved meals' })).toHaveAttribute('href', '/nutrition/library?tab=meals')
    expect(within(dialog).queryByRole('button', { name: 'Save meal' })).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('says in its name which meal it saves, starting with the words on the button', () => {
    renderButton()
    const button = screen.getByRole('button', { name: 'Save as meal: breakfast' })
    expect(button).toHaveTextContent('Save as meal')
  })

  it('says which entries were left out of the saved meal', async () => {
    const milk = makeFood({ id: 8, name: 'Milk', brand: null, basis: 'ml', serving_size: null, serving_label: null })
    const entries = [
      makeEntry({ id: 1 }),
      makeEntry({ id: 2, food_id: 12, food_name: 'Home-made hummus', brand: null, quantity: 30, unit: 'g', amount: 30 }),
      makeEntry({ id: 3, food_id: 8, food_name: 'Milk', brand: null, basis: 'ml', quantity: 200, unit: 'ml', amount: 200 }),
    ]
    // The API kept the granola and the milk: the hummus was deleted since it was logged.
    const saved = makeSavedMeal({
      items: [makePortionItem({ quantity: 1, unit: 'serving', amount: 45 }), makePortionItem({ id: 2, food: milk, quantity: 200, unit: 'ml' })],
    })
    vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(saved)
    renderButton(entries)

    const dialog = await openSheet()
    // Not "everything": what cannot be logged again is not saved.
    expect(dialog).not.toHaveTextContent(/Everything logged/)
    expect(dialog).toHaveTextContent('What is logged under breakfast on this day is saved as one meal')
    expect(dialog).toHaveTextContent('An entry that cannot be logged again, because its food was deleted or changed, is left out.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))

    const status = await within(dialog).findByRole('status')
    expect(status).toHaveTextContent('Saved “Usual breakfast” with 2 items.')
    expect(status).toHaveTextContent(
      '1 entry was left out because its food was deleted or its portion no longer fits the food: Home-made hummus.',
    )
  })

  it('names every entry that was left out, also two of the same food', async () => {
    const entries = [makeEntry({ id: 1 }), makeEntry({ id: 2 }), makeEntry({ id: 3, quantity: 2 }), makeEntry({ id: 4, food_id: null, food_name: 'Old cereal' })]
    // Two entries are 1 serving of granola; only one of them is in the saved meal.
    vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(makeSavedMeal({ items: [makePortionItem({ quantity: 1, unit: 'serving' })] }))
    renderButton(entries)

    const dialog = await openSheet()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      '3 entries were left out because their food was deleted or their portion no longer fits the food: Granola, Granola, Old cereal.',
    )
  })

  it('says nothing about entries left out when all of them were saved', async () => {
    vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(makeSavedMeal({ items: [makePortionItem({ quantity: 1, unit: 'serving' })] }))
    renderButton()

    const dialog = await openSheet()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/^Saved “Usual breakfast” with 1 item\. To eat it again, choose Saved meals when you add food\.$/)
  })

  it('saves under the suggested name when the user keeps it', async () => {
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(makeSavedMeal())
    renderButton()

    const dialog = await openSheet()
    const suggested = (within(dialog).getByLabelText('Name') as HTMLInputElement).value
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(save).toHaveBeenCalledWith({ name: suggested, eaten_on: DATE, meal: 'breakfast' })
    expect(await within(dialog).findByRole('status')).toHaveTextContent('with 1 item.')
  })

  it('shows the API’s message when nothing in the slot can be saved, and lets the user try again', async () => {
    const save = vi
      .spyOn(nutritionApi, 'saveMealFromLog')
      .mockRejectedValueOnce(new ApiError(422, 'Nothing logged in this meal can be saved: its foods are no longer available.'))
      .mockResolvedValueOnce(makeSavedMeal())
    renderButton()

    const dialog = await openSheet()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Nothing logged in this meal can be saved: its foods are no longer available.',
    )
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/^Saved/)
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('does not save without a name', async () => {
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockResolvedValue(makeSavedMeal())
    renderButton()

    const dialog = await openSheet()
    const name = within(dialog).getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, '   ')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(save).not.toHaveBeenCalled()
  })

  it('shows that it is saving and saves once', async () => {
    let resolve!: (meal: SavedMeal) => void
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockReturnValue(new Promise((res) => (resolve = res)))
    renderButton()

    const dialog = await openSheet()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    const busy = within(dialog).getByRole('button', { name: 'Saving…' })
    expect(busy).toBeDisabled()
    await userEvent.click(busy)
    expect(save).toHaveBeenCalledTimes(1)

    await act(async () => resolve(makeSavedMeal()))
    expect(within(dialog).getByRole('status')).toHaveTextContent('Saved “Usual breakfast” with 1 item.')
  })

  it('starts over when it is opened again after cancelling', async () => {
    const save = vi.spyOn(nutritionApi, 'saveMealFromLog').mockRejectedValue(new ApiError(422, 'Nothing to save.'))
    renderButton()

    let dialog = await openSheet()
    const suggested = (within(dialog).getByLabelText('Name') as HTMLInputElement).value
    await userEvent.clear(within(dialog).getByLabelText('Name'))
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Scrap this')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save meal' }))
    await within(dialog).findByRole('alert')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    dialog = await openSheet()
    expect(within(dialog).getByLabelText('Name')).toHaveValue(suggested)
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(1)
  })
})
