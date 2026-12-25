/** Horizontal bar for eaten vs target; turns amber when over the target. */
export function ProgressBar({ label, value, target, big = false }: { label: string; value: number; target: number | null; big?: boolean }) {
  const ratio = target ? value / target : 0
  const over = target != null && value > target
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={target ?? undefined}
      aria-valuenow={Math.round(value)}
      className={`${big ? 'h-3' : 'h-2'} overflow-hidden rounded-full bg-surface-2`}
    >
      <div
        className={`h-full rounded-full ${over ? 'bg-amber-400' : 'bg-accent'}`}
        style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
      />
    </div>
  )
}
