import { ArrowLeft, Download, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ExercisePicker } from '../../components/ExercisePicker'
import { ErrorText, SecondaryButton } from '../../components/ui'
import { formatDateTime, formatDuration } from '../../components/workout/format'
import { downloadText, workoutsApi, workoutsToCsv } from '../../services/workouts'
import type { WorkoutFilters, WorkoutSummary } from '../../types/workout'
import { formatWeight } from '../../utils/units'

const PAGE = 20

/** Local date (yyyy-mm-dd) to an ISO instant at the start or end of that day. */
function dayBoundary(day: string, end: boolean): string | undefined {
  if (!day) return undefined
  const [y, m, d] = day.split('-').map(Number)
  return (end ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d)).toISOString()
}

export function HistoryPage() {
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exercise, setExercise] = useState<{ id: number; name: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [items, setItems] = useState<WorkoutSummary[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const filters: WorkoutFilters = {
    status: 'completed',
    q: q.trim() || undefined,
    date_from: dayBoundary(from, false),
    date_to: dayBoundary(to, true),
    exercise_id: exercise?.id,
    limit: PAGE,
  }
  const key = JSON.stringify(filters)

  useEffect(() => {
    const handle = setTimeout(() => {
      workoutsApi.list(JSON.parse(key) as WorkoutFilters).then(
        (page) => {
          setItems(page.items)
          setTotal(page.total)
          setError(null)
        },
        () => setError('Could not load your workouts'),
      )
    }, 250)
    return () => clearTimeout(handle)
  }, [key])

  async function loadMore() {
    const page = await workoutsApi.list({ ...filters, offset: items?.length ?? 0 })
    setItems((current) => [...(current ?? []), ...page.items])
    setTotal(page.total)
  }

  async function exportAs(format: 'csv' | 'json') {
    setExporting(true)
    try {
      const workouts = await workoutsApi.exportJson()
      const stamp = new Date().toISOString().slice(0, 10)
      if (format === 'csv') downloadText(`workouts-${stamp}.csv`, workoutsToCsv(workouts), 'text/csv')
      else downloadText(`workouts-${stamp}.json`, JSON.stringify(workouts, null, 2), 'application/json')
    } catch {
      setError('Export failed. Check your connection and try again.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link to="/workout" aria-label="Back to workout" className="grid size-11 place-items-center rounded-xl hover:bg-surface-2">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <h1 className="flex-1 text-2xl font-bold">History</h1>
      </div>

      <label className="relative block">
        <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
        <input
          aria-label="Search workouts"
          placeholder="Search by workout name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="h-12 w-full rounded-xl border border-line bg-surface-2 pr-4 pl-10 focus:border-accent focus:outline-none"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-neutral-100" />
        </label>
        <label className="text-xs text-muted">
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-neutral-100" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {exercise ? (
          <button onClick={() => setExercise(null)}
            className="flex h-9 items-center gap-1 rounded-full bg-accent/15 px-3 text-sm text-accent">
            {exercise.name} <X size={14} aria-label="Clear exercise filter" />
          </button>
        ) : (
          <button onClick={() => setPicking(true)} className="h-9 rounded-full border border-line px-3 text-sm text-muted">
            Filter by exercise
          </button>
        )}
        {exercise && (
          <Link to={`/workout/exercise/${exercise.id}`} className="text-sm text-muted hover:text-accent">
            Full exercise history
          </Link>
        )}
      </div>

      {error && <ErrorText>{error}</ErrorText>}

      {items === null ? (
        <p className="py-6 text-center text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">No workouts found.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((w) => (
            <li key={w.id}>
              <Link to={`/workout/history/${w.id}`}
                className="block rounded-2xl border border-line bg-surface-1 p-4 hover:border-neutral-500">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{w.name}</span>
                  <span className="shrink-0 text-xs text-muted">{formatDateTime(w.started_at)}</span>
                </div>
                <p className="mt-1 truncate text-xs text-muted">{w.exercise_names.join(', ') || 'No exercises'}</p>
                <p className="mt-2 flex gap-4 text-xs text-neutral-300 tabular-nums">
                  <span>{formatDuration(w.duration_seconds)}</span>
                  <span>{w.completed_sets} {w.completed_sets === 1 ? 'set' : 'sets'}</span>
                  <span>{formatWeight(w.volume, w.volume_unit)}</span>
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items && items.length < total && (
        <SecondaryButton className="w-full" onClick={() => void loadMore()}>
          Load more
        </SecondaryButton>
      )}

      <div className="grid grid-cols-2 gap-2 pt-2">
        <SecondaryButton disabled={exporting} onClick={() => void exportAs('csv')} className="flex items-center justify-center gap-1.5">
          <Download size={16} aria-hidden /> Export CSV
        </SecondaryButton>
        <SecondaryButton disabled={exporting} onClick={() => void exportAs('json')} className="flex items-center justify-center gap-1.5">
          <Download size={16} aria-hidden /> Export JSON
        </SecondaryButton>
      </div>

      {picking && (
        <ExercisePicker
          title="Filter by exercise"
          onClose={() => setPicking(false)}
          onSelect={(e) => {
            setExercise({ id: e.id, name: e.name })
            setPicking(false)
          }}
        />
      )}
    </div>
  )
}
