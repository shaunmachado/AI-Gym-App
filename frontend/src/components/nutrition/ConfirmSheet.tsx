import { useState } from 'react'
import { ApiError } from '../../services/api'
import { SecondaryButton, Sheet } from '../ui'

/** Ask before an irreversible action; shows the error if it fails. */
export function ConfirmSheet({
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await onConfirm()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That did not work. Try again.')
      setBusy(false)
    }
  }

  return (
    // Escape leaves the question alone while its action runs: closing then would hide the error if it fails.
    <Sheet title={title} onClose={onClose} closeOnEscape={!busy}>
      <p className="break-words text-neutral-200">{message}</p>
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-5 flex gap-3">
        <SecondaryButton onClick={onClose} className="h-12 flex-1">
          Cancel
        </SecondaryButton>
        <button
          onClick={confirm}
          disabled={busy}
          className="h-12 flex-1 rounded-xl bg-red-500 font-semibold text-white hover:bg-red-600 disabled:opacity-50"
        >
          {confirmLabel}
        </button>
      </div>
    </Sheet>
  )
}
