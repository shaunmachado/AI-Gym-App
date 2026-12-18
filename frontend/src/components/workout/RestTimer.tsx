import { Timer, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { formatClock } from './format'
import { useNow } from './hooks'

/** Countdown shown after a set is completed. `endsAt` is a timestamp in ms. */
export function RestTimer({
  endsAt,
  total,
  onChange,
  onDismiss,
}: {
  endsAt: number
  total: number
  onChange: (endsAt: number, total: number) => void
  onDismiss: () => void
}) {
  const now = useNow(250)
  const remaining = Math.ceil((endsAt - now) / 1000)
  const done = remaining <= 0
  const buzzed = useRef(false)

  useEffect(() => {
    if (done && !buzzed.current) {
      buzzed.current = true
      navigator.vibrate?.([200, 100, 200])
    }
  }, [done])

  const adjust = (seconds: number) => {
    const next = Math.max(now, endsAt + seconds * 1000)
    onChange(next, Math.max(0, total + seconds))
  }
  const progress = total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0

  return (
    <div
      role="timer"
      aria-label="Rest timer"
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 px-3 pb-2"
    >
      <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-line bg-surface-1 shadow-lg shadow-black/50">
        <div className="h-1 bg-accent transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
        <div className="flex items-center gap-2 p-2">
          <Timer size={20} className={done ? 'text-accent' : 'text-muted'} aria-hidden />
          <span className="min-w-16 text-2xl font-semibold tabular-nums" aria-live="polite">
            {done ? 'Go!' : formatClock(remaining)}
          </span>
          <span className="flex-1 text-xs text-muted">{done ? 'Rest over' : 'Rest'}</span>
          <button onClick={() => adjust(-15)} className="h-11 rounded-xl bg-surface-2 px-3 text-sm font-medium">
            −15s
          </button>
          <button onClick={() => adjust(15)} className="h-11 rounded-xl bg-surface-2 px-3 text-sm font-medium">
            +15s
          </button>
          <button
            aria-label="Dismiss rest timer"
            onClick={onDismiss}
            className="grid size-11 place-items-center rounded-xl text-muted hover:bg-surface-2"
          >
            <X size={20} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  )
}
