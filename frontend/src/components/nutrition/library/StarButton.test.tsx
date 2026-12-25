import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import { makeFood } from '../../../test/nutritionFixtures'
import type { Food } from '../../../types/nutrition'
import { StarButton } from './StarButton'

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

describe('StarButton', () => {
  it('stars a food at once and reports the new state when the API has confirmed it', async () => {
    const saving = deferred<Food>()
    const save = vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(saving.promise)
    const onChange = vi.fn()
    render(<StarButton food={makeFood()} onChange={onChange} />)

    const star = screen.getByRole('button', { name: 'Save Granola' })
    expect(star).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(star)

    // The answer is still on its way: the star already shows the new state, and that it is working.
    expect(star).toHaveAccessibleName('Remove Granola from saved')
    expect(star).toHaveAttribute('aria-pressed', 'true')
    expect(star).toHaveAttribute('aria-busy', 'true')
    expect(save).toHaveBeenCalledWith(7)
    expect(onChange).not.toHaveBeenCalled()

    await act(async () => saving.resolve(makeFood({ is_saved: true })))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true)
    expect(star).toHaveAttribute('aria-busy', 'false')
    expect(star).toHaveAttribute('aria-pressed', 'true')
  })

  it('unstars a saved food', async () => {
    const unsave = vi.spyOn(nutritionApi, 'unsaveFood').mockResolvedValue(undefined)
    const save = vi.spyOn(nutritionApi, 'saveFood')
    const onChange = vi.fn()
    render(<StarButton food={makeFood({ is_saved: true })} onChange={onChange} />)

    const star = screen.getByRole('button', { name: 'Remove Granola from saved' })
    expect(star).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(star)

    expect(unsave).toHaveBeenCalledWith(7)
    expect(save).not.toHaveBeenCalled()
    expect(star).toHaveAccessibleName('Save Granola')
    expect(star).toHaveAttribute('aria-pressed', 'false')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('changes back and shows the API message when starring is refused', async () => {
    const refused = deferred<Food>()
    vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(refused.promise)
    const onChange = vi.fn()
    render(<StarButton food={makeFood()} onChange={onChange} />)

    const star = screen.getByRole('button', { name: 'Save Granola' })
    await userEvent.click(star)
    expect(star).toHaveAttribute('aria-pressed', 'true')

    await act(async () => refused.reject(new ApiError(404, 'Food not found')))
    expect(screen.getByRole('alert')).toHaveTextContent('Food not found')
    expect(star).toHaveAttribute('aria-pressed', 'false')
    expect(star).toHaveAccessibleName('Save Granola')
    expect(star).toHaveAttribute('aria-busy', 'false')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps the star when removing fails, with a plain message for a network error', async () => {
    vi.spyOn(nutritionApi, 'unsaveFood').mockRejectedValue(new TypeError('Failed to fetch'))
    const onChange = vi.fn()
    render(<StarButton food={makeFood({ is_saved: true })} onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: 'Remove Granola from saved' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not remove this food from your saved foods.')
    expect(screen.getByRole('button', { name: 'Remove Granola from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('ignores taps while a call is running', async () => {
    const saving = deferred<Food>()
    const save = vi.spyOn(nutritionApi, 'saveFood').mockReturnValue(saving.promise)
    const unsave = vi.spyOn(nutritionApi, 'unsaveFood').mockResolvedValue(undefined)
    render(<StarButton food={makeFood()} />)

    const star = screen.getByRole('button', { name: 'Save Granola' })
    await userEvent.dblClick(star)
    await userEvent.click(star)

    expect(save).toHaveBeenCalledTimes(1)
    expect(unsave).not.toHaveBeenCalled()
    expect(star).toHaveAttribute('aria-pressed', 'true')

    // Once the call has ended the star works again.
    await act(async () => saving.resolve(makeFood({ is_saved: true })))
    await userEvent.click(star)
    expect(unsave).toHaveBeenCalledWith(7)
    expect(star).toHaveAttribute('aria-pressed', 'false')
  })

  it('tries again on the next tap after a failure, and takes the message away', async () => {
    const save = vi
      .spyOn(nutritionApi, 'saveFood')
      .mockRejectedValueOnce(new ApiError(500, 'Server exploded'))
      .mockResolvedValueOnce(makeFood({ is_saved: true }))
    const onChange = vi.fn()
    render(<StarButton food={makeFood()} onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: 'Save Granola' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')

    await userEvent.click(screen.getByRole('button', { name: 'Save Granola' }))
    expect(save).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Granola from saved' })).toHaveAttribute('aria-pressed', 'true')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('shows what the food says once the food itself changes', async () => {
    vi.spyOn(nutritionApi, 'saveFood').mockResolvedValue(makeFood({ is_saved: true }))
    const { rerender } = render(<StarButton food={makeFood()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save Granola' }))
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')

    // The parent took the new state over: nothing changes on screen.
    rerender(<StarButton food={makeFood({ is_saved: true })} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')

    // The list was loaded again and the food is no longer starred (removed on another device).
    rerender(<StarButton food={makeFood({ is_saved: false })} />)
    expect(screen.getByRole('button', { name: 'Save Granola' })).toHaveAttribute('aria-pressed', 'false')
  })
})
