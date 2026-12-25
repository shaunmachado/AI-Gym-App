import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-surface-1 p-5 ${className}`}>{children}</section>
}

export function Button({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`h-12 w-full rounded-xl bg-accent font-semibold text-black transition hover:bg-accent-strong
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent
        disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...props}
    />
  )
}

export function TextField({ label, id, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <input
        id={id}
        className="h-12 w-full rounded-xl border border-line bg-surface-2 px-4 text-base text-neutral-100
          placeholder:text-neutral-500 focus:border-accent focus:outline-none"
        {...props}
      />
    </label>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
      {children}
    </p>
  )
}

// The sheets that are open. Only the one on top answers the keyboard: the last one in the page, which is drawn over the others.
const openSheets = new Set<HTMLElement>()

/** What has the keyboard focus, when that is something on the page and not the page as a whole. */
function focused(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/** A full-height bottom sheet / dialog for pickers and forms.
 * It takes the keyboard focus while it is open: the focus moves into it, Tab stays inside it,
 * Escape closes it, and the focus goes back to what opened it. */
export function Sheet({
  title,
  onClose,
  closeOnEscape = true,
  children,
}: {
  title: string
  onClose: () => void
  /** Pass false while closing would hide what a running action is about to say. */
  closeOnEscape?: boolean
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const escape = useRef({ onClose, closeOnEscape })
  useEffect(() => {
    escape.current = { onClose, closeOnEscape }
  })
  // What had the focus when the sheet was asked for. Read while rendering: a field of the sheet that
  // asks for the focus (autoFocus) has it before the effect below runs.
  const [asked] = useState(focused)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    // Usually both are the button that opened the sheet. When this sheet took the place of another, what
    // has the focus now is what opened that one (it got the focus back a moment ago), and what was
    // pressed is gone with the other sheet.
    const now = focused()
    const opener = now && !dialog.contains(now) ? now : asked
    openSheets.add(dialog)
    const onTop = () =>
      ![...openSheets].some((other) => other !== dialog && dialog.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)
    const holdFocus = () => {
      if (onTop() && !dialog.contains(document.activeElement)) dialog.focus()
    }
    holdFocus()
    // What had the focus can be taken off the sheet (a step of it was replaced): the focus would drop to the page behind.
    const observer = new MutationObserver(holdFocus)
    observer.observe(dialog, { childList: true, subtree: true })

    const onKeyDown = (event: KeyboardEvent) => {
      // A key that something on the sheet has dealt with itself is not the sheet's.
      if (!onTop() || event.isComposing || event.defaultPrevented) return
      if (event.key === 'Escape') {
        if (escape.current.closeOnEscape) escape.current.onClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      const outside = !dialog.contains(active) || active === dialog
      if (event.shiftKey ? !(outside || active === first) : !(outside || active === last)) return
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
      if (!next || document.activeElement !== next) dialog.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', holdFocus)
    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', holdFocus)
      openSheets.delete(dialog)
      // The sheet is off the page (it still is on it when React only runs the effects again, in development):
      // back to what opened it, unless that is gone too or the focus has already moved on to something else.
      if (!dialog.isConnected && opener?.isConnected && !focused()) opener.focus()
    }
  }, [asked])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-t-2xl border border-line bg-surface-1 focus:outline-none sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          {/* The title is often the only place a name is shown ("Edit <food>"), so it gets two lines before it is
              cut off. It may shrink, and a long word without spaces breaks, which leaves Close on the screen. */}
          <h2 className="line-clamp-2 min-w-0 font-semibold break-words">{title}</h2>
          <button onClick={onClose} className="shrink-0 rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2">
            Close
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  )
}

export function SecondaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`h-11 rounded-xl border border-line px-4 text-sm font-medium text-neutral-200 transition
        hover:border-neutral-500 disabled:opacity-50 ${className}`}
      {...props}
    />
  )
}
