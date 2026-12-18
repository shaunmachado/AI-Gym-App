import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { TIME_RANGES } from '../../services/analytics'
import type { TimeRange } from '../../types/analytics'
import { Card, ErrorText } from '../ui'

export function RangeFilter({ value, onChange }: { value: TimeRange; onChange: (range: TimeRange) => void }) {
  return (
    <div role="group" aria-label="Time range" className="flex rounded-xl border border-line bg-surface-1 p-1">
      {TIME_RANGES.map((range) => (
        <button
          key={range.value}
          type="button"
          aria-pressed={value === range.value}
          onClick={() => onChange(range.value)}
          className={`h-8 flex-1 rounded-lg px-2 text-xs font-semibold transition ${
            value === range.value ? 'bg-accent text-black' : 'text-muted hover:text-neutral-100'
          }`}
        >
          {range.label}
        </button>
      ))}
    </div>
  )
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface-1 p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  )
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center py-10 text-center">
      <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-accent/15 text-accent">
        <Icon size={22} aria-hidden />
      </span>
      <h3 className="font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-xs text-sm text-muted">{children}</p>}
    </Card>
  )
}

export function ChartCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-4">
      <h3 className="font-semibold">{title}</h3>
      {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      <div className="mt-3 h-56">{children}</div>
    </Card>
  )
}

/** Loading / error wrapper for a section. */
export function Loadable({ loading, error, children }: { loading: boolean; error?: string; children: () => ReactNode }) {
  if (error) return <ErrorText>{error}</ErrorText>
  if (loading) return <p className="py-8 text-center text-sm text-muted">Loading…</p>
  return <>{children()}</>
}
