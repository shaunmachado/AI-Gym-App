import { Search } from 'lucide-react'
import { useState } from 'react'
import type { Food, FoodScope } from '../../types/nutrition'
import { SecondaryButton } from '../ui'
import { foodDetail, foodRows } from './library/foodLabel'
import { StarButton } from './library/StarButton'
import { useFoodList } from './library/useFoodList'
import { fmtKcal } from './portion'

const RECENT_LIMIT = 20
// A scope lists everything in it, so it asks for as many foods as the API gives at once.
const SCOPE_LIMIT = 100

/** What each scope shows: the heading without and with a query, and the texts for an empty list. */
const SCOPES: Record<FoodScope, { label: string; list: string; results: string; empty: string; noMatch: (query: string) => string }> = {
  all: {
    label: 'All',
    list: 'Recent foods',
    results: 'Results',
    empty: 'No recent foods yet. Scan a barcode or search to add one.',
    noMatch: (query) => `No foods match “${query}”.`,
  },
  saved: {
    label: 'Saved',
    list: 'Saved foods',
    results: 'Results in saved foods',
    empty: 'No saved foods yet. Tap the star next to a food to save it.',
    noMatch: (query) => `No saved foods match “${query}”.`,
  },
  custom: {
    label: 'My foods',
    list: 'My foods',
    results: 'Results in my foods',
    empty: 'You have not entered any foods of your own yet.',
    noMatch: (query) => `None of your own foods match “${query}”.`,
  },
  recipes: {
    label: 'Recipes',
    list: 'Recipes',
    results: 'Results in recipes',
    empty: 'You have no recipes yet. Make one in the food library.',
    noMatch: (query) => `No recipes match “${query}”.`,
  },
}

const SCOPE_OPTIONS = (['all', 'saved', 'custom', 'recipes'] as const).map((value) => ({ value, label: SCOPES[value].label }))

/** Search the user's and cached foods, in everything or in one scope (saved, own foods, recipes).
 * An empty query lists recently logged foods in "All" and everything in any other scope. */
export function FoodSearch({
  onPick,
  onCreate,
  onStar,
  excludeFoodId,
}: {
  onPick: (food: Food) => void
  /** Offer "Create ..." when nothing matches. Left out (e.g. when picking an ingredient), the offer is hidden. */
  onCreate?: (name: string) => void
  /** A food in the results was starred or unstarred, or the API refused and it is as before again. This
   * can come after the food was picked: the caller then has the food with the star that was taken back. */
  onStar?: (foodId: number, saved: boolean) => void
  /** A food to leave out of the results: the recipe being edited (a recipe cannot contain itself). */
  excludeFoodId?: number
}) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<FoodScope>('all')
  const trimmed = query.trim()
  const list = useFoodList(scope, query, scope === 'all' ? RECENT_LIMIT : SCOPE_LIMIT)
  const foods = list.foods?.filter((food) => food.id !== excludeFoodId)
  // Nothing to show only because the one food that was found is left out: the scope is not empty, and the search did match.
  const onlyExcluded = !!list.foods?.length && foods?.length === 0
  const texts = SCOPES[scope]
  const heading = trimmed ? texts.results : texts.list
  // A food made here is the user's own food, so it is not offered among saved foods or recipes.
  const canCreate = !!trimmed && !!onCreate && (scope === 'all' || scope === 'custom')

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
      {/* The look of Segmented, a little taller: these are tapped with a thumb all the time. */}
      <div role="group" aria-label="Search in" className="flex gap-1 rounded-xl border border-line bg-surface-2 p-1">
        {SCOPE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === scope}
            onClick={() => setScope(option.value)}
            className={`h-11 min-w-0 flex-1 truncate rounded-lg px-2 text-sm font-medium transition ${
              option.value === scope ? 'bg-accent/15 text-accent' : 'text-muted hover:text-neutral-100'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <h2 className="text-sm font-semibold text-muted">{heading}</h2>
      {list.loading && <p className="text-sm text-muted">{trimmed ? 'Searching…' : 'Loading…'}</p>}
      {list.error && <p role="alert" className="text-sm text-red-300">{list.error}</p>}
      {foods?.length === 0 && (
        <div className="space-y-3 rounded-xl border border-line p-4 text-sm text-muted">
          <p>
            {onlyExcluded
              ? 'The only food here is the recipe you are editing. A recipe cannot be an ingredient of itself.'
              : trimmed
                ? texts.noMatch(trimmed)
                : texts.empty}
          </p>
          {canCreate && (
            <SecondaryButton type="button" onClick={() => onCreate(trimmed)} className="w-full">
              Create “{trimmed}”
            </SecondaryButton>
          )}
        </div>
      )}
      {!!foods?.length && (
        <ul aria-label={heading} className="divide-y divide-line rounded-xl border border-line">
          {foodRows(foods).map(({ food, label, same }) => (
            <li key={food.id} className="flex items-center">
              <button
                type="button"
                onClick={() => onPick(food)}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-2 pl-4 text-left hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{food.name}</span>
                  <span className="block truncate text-sm text-muted">{foodDetail(food) || '\u00a0'}</span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  {fmtKcal(food.per_100.energy_kcal)} kcal
                  <span className="block text-xs text-muted">per 100 {food.basis}</span>
                </span>
                {/* Two rows can show the same name, brand and calories: a screen reader then hears which row this is. */}
                {same && <span className="sr-only">, row {same.row}</span>}
              </button>
              {/* Next to the pick button, not inside it: starring a food must not pick it. */}
              {/* The row is the starred food from the tap on, not from the API's answer: it can be picked in between. */}
              <StarButton
                food={food}
                label={label}
                onToggle={(saved) => {
                  list.patch(food.id, { is_saved: saved })
                  onStar?.(food.id, saved)
                }}
                className="mr-1"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
