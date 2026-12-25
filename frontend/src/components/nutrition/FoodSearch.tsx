import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Food } from '../../types/nutrition'
import { SecondaryButton } from '../ui'
import { fmtKcal } from './portion'

const DEBOUNCE_MS = 300

interface Results {
  query: string
  foods?: Food[]
  error?: string
}

/** Search the user's and cached foods; an empty query lists recently logged foods. */
export function FoodSearch({
  onPick,
  onCreate,
  excludeFoodId,
}: {
  onPick: (food: Food) => void
  /** Offer "Create ..." when nothing matches. Left out (e.g. when picking an ingredient), the offer is hidden. */
  onCreate?: (name: string) => void
  /** A food to leave out of the results, e.g. the recipe being edited (a recipe cannot contain itself). */
  excludeFoodId?: number
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Results | null>(null)
  const trimmed = query.trim()

  useEffect(() => {
    let active = true
    const timer = setTimeout(
      () => {
        nutritionApi
          .searchFoods(trimmed)
          .then((foods) => active && setResults({ query: trimmed, foods }))
          .catch((err: unknown) =>
            active && setResults({ query: trimmed, error: err instanceof ApiError ? err.message : 'Could not search foods' }),
          )
      },
      trimmed ? DEBOUNCE_MS : 0,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [trimmed])

  const latest = results?.query === trimmed ? results : null
  const current = latest?.foods ? { ...latest, foods: latest.foods.filter((food) => food.id !== excludeFoodId) } : latest

  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">Search foods</span>
        <Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          placeholder="Search foods or brands"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-12 w-full rounded-xl border border-line bg-surface-2 pr-4 pl-11 text-base text-neutral-100
            placeholder:text-neutral-500 focus:border-accent focus:outline-none"
        />
      </label>

      <h2 className="text-sm font-semibold text-muted">{trimmed ? 'Results' : 'Recent foods'}</h2>
      {!current && <p className="text-sm text-muted">Searching…</p>}
      {current?.error && <p role="alert" className="text-sm text-red-300">{current.error}</p>}
      {current?.foods?.length === 0 && (
        <div className="space-y-3 rounded-xl border border-line p-4 text-sm text-muted">
          <p>{trimmed ? `No foods match “${trimmed}”.` : 'No recent foods yet. Scan a barcode or search to add one.'}</p>
          {trimmed && onCreate && (
            <SecondaryButton onClick={() => onCreate(trimmed)} className="w-full">
              Create “{trimmed}”
            </SecondaryButton>
          )}
        </div>
      )}
      {!!current?.foods?.length && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {current.foods.map((food) => (
            <li key={food.id}>
              <button onClick={() => onPick(food)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{food.name}</span>
                  <span className="block truncate text-sm text-muted">
                    {[food.brand, food.is_custom ? 'My food' : null].filter(Boolean).join(' · ') || '\u00a0'}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  {fmtKcal(food.per_100.energy_kcal)} kcal
                  <span className="block text-xs text-muted">per 100 {food.basis}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
