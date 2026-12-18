import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { exercisesApi, labelize } from '../services/exercises'
import type { ExerciseSummary } from '../types/exercise'
import { ErrorText, Sheet } from './ui'

/** Searchable exercise chooser used by the program builder and the live workout screen. */
export function ExercisePicker({ onSelect, onClose, title = 'Add exercise' }: {
  onSelect: (exercise: ExerciseSummary) => void
  onClose: () => void
  title?: string
}) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ExerciseSummary[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const handle = setTimeout(() => {
      exercisesApi
        .list({ q: query || undefined, limit: 100 })
        .then((page) => {
          setItems(page.items)
          setError(null)
        })
        .catch(() => setError('Could not load exercises'))
    }, 200)
    return () => clearTimeout(handle)
  }, [query])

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
      <ul className="divide-y divide-line">
        {items.map((exercise) => (
          <li key={exercise.id}>
            <button
              onClick={() => onSelect(exercise)}
              className="flex w-full flex-col items-start py-3 text-left hover:text-accent"
            >
              <span className="font-medium">{exercise.name}</span>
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
