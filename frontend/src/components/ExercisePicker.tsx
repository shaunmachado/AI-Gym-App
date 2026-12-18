import { Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { exercisesApi, labelize } from '../services/exercises'
import type { ExerciseSummary } from '../types/exercise'
import { QuickCreateExercise } from './exercises/QuickCreateExercise'
import { ErrorText, Sheet } from './ui'

/**
 * Searchable exercise chooser used by the program builder and the live workout screen.
 * With `allowCreate`, a missing exercise can be created on the spot and is selected straight away.
 */
export function ExercisePicker({ onSelect, onClose, title = 'Add exercise', allowCreate = false }: {
  onSelect: (exercise: ExerciseSummary) => void
  onClose: () => void
  title?: string
  allowCreate?: boolean
}) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ExerciseSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const handle = setTimeout(() => {
      exercisesApi
        .list({ q: query || undefined, limit: 100 })
        .then((page) => {
          setItems(page.items)
          setLoaded(true)
          setError(null)
        })
        .catch(() => setError('Could not load exercises'))
    }, 200)
    return () => clearTimeout(handle)
  }, [query])

  if (creating) {
    return (
      <Sheet title="New exercise" onClose={onClose}>
        <QuickCreateExercise initialName={query.trim()} onCreated={onSelect} onCancel={() => setCreating(false)} />
      </Sheet>
    )
  }

  const createButton = allowCreate && (
    <button
      type="button"
      onClick={() => setCreating(true)}
      className="mb-2 flex w-full items-center gap-3 rounded-xl border border-dashed border-accent/50 px-4 py-3 text-left text-accent hover:bg-accent/10"
    >
      <Plus size={18} aria-hidden />
      <span className="font-medium">{query.trim() ? `Create "${query.trim()}"` : 'Create a new exercise'}</span>
    </button>
  )

  return (
    <Sheet title={title} onClose={onClose}>
      <label className="relative mb-4 block">
        <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
        <input
          autoFocus
          aria-label="Search exercises"
          placeholder="Search exercises"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-12 w-full rounded-xl border border-line bg-surface-2 pr-4 pl-10 focus:border-accent focus:outline-none"
        />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      {createButton}
      {loaded && items.length === 0 && (
        <p className="py-3 text-sm text-muted">
          No exercises match{query ? ` "${query.trim()}"` : ''}.{allowCreate ? ' Create it above.' : ''}
        </p>
      )}
      <ul className="divide-y divide-line">
        {items.map((exercise) => (
          <li key={exercise.id}>
            <button
              onClick={() => onSelect(exercise)}
              className="flex w-full flex-col items-start py-3 text-left hover:text-accent"
            >
              <span className="font-medium">
                {exercise.name}
                {exercise.is_custom && <span className="ml-2 text-xs text-accent">Custom</span>}
              </span>
              <span className="text-xs text-muted">
                {labelize(exercise.category)} · {exercise.primary_muscles.map(labelize).join(', ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
