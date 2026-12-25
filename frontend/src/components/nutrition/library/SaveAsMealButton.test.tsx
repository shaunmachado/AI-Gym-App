import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makePortionItem, makeSavedMeal } from '../../../test/nutritionFixtures'
import type { SavedMeal } from '../../../types/nutrition'
import { SaveAsMealButton } from './SaveAsMealButton'

const DATE = '2026-12-20'

function renderButton() {
  render(
    <MemoryRouter>
      <SaveAsMealButton date={DATE} meal="breakfast" mealLabel="Breakfast" />
    </MemoryRouter>,
  )
}

async function openSheet() {
  await userEvent.click(screen.getByRole('button', { name: 'Save as meal' }))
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
