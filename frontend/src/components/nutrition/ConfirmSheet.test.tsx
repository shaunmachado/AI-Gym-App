import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { ConfirmSheet } from './ConfirmSheet'

function renderConfirm(onConfirm: () => Promise<void>) {
  const onClose = vi.fn()
  render(<ConfirmSheet title="Delete food?" message="Delete Granola?" confirmLabel="Delete" onConfirm={onConfirm} onClose={onClose} />)
  return onClose
}

describe('ConfirmSheet', () => {
  it('closes on Escape while nothing is running', async () => {
    const onConfirm = vi.fn()
    const onClose = renderConfirm(onConfirm)

    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('stays open on Escape while the action is running, so that its error is not lost', async () => {
    let refuse!: (error: unknown) => void
    const onClose = renderConfirm(() => new Promise<void>((_, reject) => (refuse = reject)))

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await userEvent.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => refuse(new ApiError(500, 'Server exploded')))
    expect(screen.getByRole('alert')).toHaveTextContent('Server exploded')
    // The action is over: Escape closes again.
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
