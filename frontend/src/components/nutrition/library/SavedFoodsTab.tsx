import { Star } from 'lucide-react'
import { Link } from 'react-router'
import { ErrorText, SecondaryButton } from '../../ui'
import { foodDetail, foodRows, per100Label } from './foodLabel'
import { ADD_FOOD_URL } from './links'
import { LogFoodButton } from './LogFoodButton'
import { StarButton } from './StarButton'
import { useFoodList } from './useFoodList'

const LIMIT = 100

/** Library tab: the foods the user starred, each ready to log or to take off the list. */
export function SavedFoodsTab() {
  const { foods, error, loading, reload, patch } = useFoodList('saved', '', LIMIT)

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-muted">Saved foods</h2>
      {loading && <p className="text-sm text-muted">Loading…</p>}
      {error && (
        <>
          <ErrorText>{error}</ErrorText>
          <SecondaryButton onClick={reload} className="w-full">
            Try again
          </SecondaryButton>
        </>
      )}

      {foods?.length === 0 && (
        <div className="space-y-3 rounded-xl border border-line p-4 text-sm text-muted">
          <p className="font-medium text-neutral-200">No saved foods yet.</p>
          <p>
            Tap the star <Star size={14} className="inline align-text-bottom" aria-hidden /> next to a food in the search
            results, or on the screen where you choose its portion. Starred foods are kept here so you can log them quickly.
          </p>
          <Link
            to={ADD_FOOD_URL}
            className="flex h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-medium text-neutral-200
              hover:border-neutral-500"
          >
            Search foods
          </Link>
        </div>
      )}

      {!!foods?.length && (
        <>
          <p className="text-sm text-muted">Tap the plus to add a food to today’s diary.</p>
          <ul aria-label="Saved foods" className="divide-y divide-line rounded-xl border border-line">
            {foodRows(foods).map(({ food, label }) => (
              <li key={food.id} className="flex items-center gap-1 py-1.5 pr-1 pl-4">
                {/* An unstarred food stays in place until the list is loaded again, so a slip of the thumb is one tap to undo. */}
                <div className={`min-w-0 flex-1 ${food.is_saved ? '' : 'opacity-60'}`}>
                  <p className="truncate font-medium">{food.name}</p>
                  {food.is_saved ? (
                    <p className="truncate text-sm text-muted">{[per100Label(food), foodDetail(food)].filter(Boolean).join(' · ')}</p>
                  ) : (
                    <p className="text-sm text-muted">Removed from saved. Tap the star to keep it.</p>
                  )}
                </div>
                <LogFoodButton food={food} label={label} />
                <StarButton food={food} label={label} onChange={(saved) => patch(food.id, { is_saved: saved })} />
              </li>
            ))}
          </ul>
          {foods.length >= LIMIT && (
            <p className="text-sm text-muted">
              These are the first {LIMIT}. Search with “Saved” selected when you add food to find the others.
            </p>
          )}
        </>
      )}
    </div>
  )
}
