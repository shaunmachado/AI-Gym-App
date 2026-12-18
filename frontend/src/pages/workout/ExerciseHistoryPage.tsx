import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ErrorText, SecondaryButton } from '../../components/ui'
import { formatDate, formatSet } from '../../components/workout/format'
import { exercisesApi } from '../../services/exercises'
import { workoutsApi } from '../../services/workouts'
import { useAuth } from '../../stores/auth-context'
import type { ExerciseHistoryEntry } from '../../types/workout'
import { formatWeight } from '../../utils/units'

const PAGE = 20

/** /workout/exercise/:exerciseId — every completed session with this exercise. */
export function ExerciseHistoryPage() {
  const { exerciseId } = useParams()
  const id = Number(exerciseId)
  const navigate = useNavigate()
  const { user } = useAuth()
  const unit = user?.profile.weight_unit ?? 'lb'
  const [name, setName] = useState<string | null>(null)
  const [items, setItems] = useState<ExerciseHistoryEntry[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    exercisesApi.get(id).then((e) => setName(e.name), () => setName(null))
    workoutsApi.exerciseHistory(id, { limit: PAGE }).then(
      (page) => {
        setItems(page.items)
        setTotal(page.total)
      },
      () => setError('Could not load the exercise history'),
    )
  }, [id])

  async function loadMore() {
    const page = await workoutsApi.exerciseHistory(id, { limit: PAGE, offset: items?.length ?? 0 })
    setItems((current) => [...(current ?? []), ...page.items])
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button aria-label="Back" onClick={() => navigate(-1)} className="grid size-11 place-items-center rounded-xl hover:bg-surface-2">
          <ArrowLeft size={20} aria-hidden />
        </button>
        <div className="min-w-0">
          <p className="text-xs text-muted">Exercise history</p>
          <h1 className="truncate text-xl font-bold">{name ?? 'Exercise'}</h1>
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {items === null ? (
        !error && <p className="py-6 text-center text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">No completed workouts with this exercise yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface-1 text-left text-xs text-muted uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Sets</th>
                <th className="px-3 py-2 text-right font-medium">Volume ({unit})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((entry) => (
                <tr key={entry.session_id} className="align-top">
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link to={`/workout/history/${entry.session_id}`} className="hover:text-accent">
                      {formatDate(entry.date)}
                    </Link>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {entry.sets.map((set) => (
                        <span key={set.id} className={set.set_type === 'warmup' ? 'text-muted' : ''}>
                          {formatSet(set, unit)}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatWeight(entry.volume)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items && items.length < total && (
        <SecondaryButton className="w-full" onClick={() => void loadMore()}>
          Load more
        </SecondaryButton>
      )}
    </div>
  )
}
