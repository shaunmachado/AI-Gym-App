import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Sheet } from './ui'

/** A page with a button that opens a sheet, and a button that comes after the sheet in the page. */
function Page({ closeOnEscape }: { closeOnEscape?: boolean }) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(1)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Sheet title="Pick one" onClose={() => setOpen(false)} closeOnEscape={closeOnEscape}>
          {step === 1 ? (
            <>
              <button onClick={() => setStep(2)}>First</button>
              <button>Second</button>
            </>
          ) : (
            <input aria-label="Quantity" />
          )}
        </Sheet>
      )}
      <button>Behind</button>
    </>
  )
}

/** A page whose sheet has a field that asks for the focus, and can be swapped for a second sheet. */
function PickerPage() {
  const [open, setOpen] = useState<'none' | 'picker' | 'confirm'>('none')
  return (
    <>
      <button onClick={() => setOpen('picker')}>Open</button>
      {open === 'picker' && (
        <Sheet title="Picker" onClose={() => setOpen('none')}>
          <input aria-label="Search" autoFocus />
          <button onClick={() => setOpen('confirm')}>Delete</button>
        </Sheet>
      )}
      {open === 'confirm' && (
        <Sheet title="Sure?" onClose={() => setOpen('none')}>
          <button onClick={() => setOpen('none')}>Yes</button>
        </Sheet>
      )}
    </>
  )
}

describe('Sheet', () => {
  it('leaves the focus on a field of its own that asked for it, and still gives it back to what opened the sheet', async () => {
    render(<PickerPage />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    expect(screen.getByLabelText('Search')).toHaveFocus()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('behaves the same when React runs its effects twice, as it does in development', async () => {
    render(
      <StrictMode>
        <PickerPage />
      </StrictMode>,
    )
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    expect(screen.getByLabelText('Search')).toHaveFocus()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('when one sheet takes the place of another, gives the focus back to what opened the first', async () => {
    render(<PickerPage />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    // The button that is pressed goes away with its sheet.
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const second = screen.getByRole('dialog', { name: 'Sure?' })
    expect(second).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('leaves Escape to a part of it that has dealt with the key itself', async () => {
    const onClose = vi.fn()
    render(
      <Sheet title="Pick one" onClose={onClose}>
        <input aria-label="Inner" onKeyDown={(event) => event.key === 'Escape' && event.preventDefault()} />
        <button>Other</button>
      </Sheet>,
    )
    await userEvent.click(screen.getByLabelText('Inner'))
    await userEvent.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Other' }))
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('takes the focus when it opens and gives it back to what opened it', async () => {
    render(<Page />)
    const opener = screen.getByRole('button', { name: 'Open' })
    opener.focus()
    await userEvent.keyboard('{Enter}')

    const dialog = screen.getByRole('dialog', { name: 'Pick one' })
    expect(dialog).toHaveFocus()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('keeps Tab inside the sheet, in both directions', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    const dialog = screen.getByRole('dialog')
    const close = within(dialog).getByRole('button', { name: 'Close' })
    const second = within(dialog).getByRole('button', { name: 'Second' })

    await userEvent.tab()
    expect(close).toHaveFocus()
    await userEvent.tab()
    await userEvent.tab()
    expect(second).toHaveFocus()
    // After the last one comes the first again, not the page behind the sheet.
    await userEvent.tab()
    expect(close).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(second).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Behind' })).not.toHaveFocus()
  })

  it('takes the focus back from the page behind it', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    screen.getByRole('button', { name: 'Behind' }).focus()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it('closes on Escape, unless it is told not to', async () => {
    const { unmount } = render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    unmount()

    render(<Page closeOnEscape={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('keeps the focus when the part of it that had the focus is replaced', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    const dialog = screen.getByRole('dialog')

    // The button that is pressed goes away with its step: the focus must not drop to the page.
    await userEvent.click(within(dialog).getByRole('button', { name: 'First' }))
    expect(within(dialog).getByLabelText('Quantity')).toBeInTheDocument()
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('still closes on a tap beside it, and not on a tap on it', async () => {
    const onClose = vi.fn()
    render(
      <Sheet title="Pick one" onClose={onClose}>
        <p>Content</p>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog')
    await userEvent.click(screen.getByText('Content'))
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.click(dialog.parentElement as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('leaves the keyboard to the page again once it is closed', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.keyboard('{Escape}')

    const behind = screen.getByRole('button', { name: 'Behind' })
    behind.focus()
    expect(behind).toHaveFocus()
  })

  it('only the sheet on top answers Escape', async () => {
    const closeUnder = vi.fn()
    const closeTop = vi.fn()
    render(
      <Sheet title="Under" onClose={closeUnder}>
        <Sheet title="On top" onClose={closeTop}>
          <button>Inside</button>
        </Sheet>
      </Sheet>,
    )
    await userEvent.keyboard('{Escape}')
    expect(closeTop).toHaveBeenCalledTimes(1)
    expect(closeUnder).not.toHaveBeenCalled()
  })

  it('lets a long title wrap onto a second line before it is cut off, keeps Close on the screen and the whole title as its name', () => {
    for (const name of [
      'Overnight oats with banana, peanut butter, chia seeds and a lot of other things',
      'post_workout_protein_shake_with_banana_and_oats_and_a_lot_more',
    ]) {
      const { unmount } = render(
        <Sheet title={`Edit ${name}`} onClose={vi.fn()}>
          <p>Content</p>
        </Sheet>,
      )
      const dialog = screen.getByRole('dialog', { name: `Edit ${name}` })
      const heading = within(dialog).getByRole('heading', { name: `Edit ${name}` })
      // The whole title is in the page: only what does not fit on two lines is hidden from sight.
      expect(heading).toHaveTextContent(`Edit ${name}`)
      // jsdom has no layout. What can be checked: the title is cut off after two lines and not after one, it
      // may shrink and a word without spaces may break (or it would push Close off the screen), and Close may not shrink.
      expect(heading).toHaveClass('line-clamp-2', 'min-w-0', 'break-words')
      expect(heading).not.toHaveClass('truncate')
      expect(heading).not.toHaveClass('whitespace-nowrap')
      expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveClass('shrink-0')
      unmount()
    }
  })
})
