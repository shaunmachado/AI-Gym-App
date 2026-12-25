import { Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { nutritionApi } from '../../../services/nutrition'
import type { SavedMeal } from '../../../types/nutrition'
import { todayIso } from '../../../utils/dates'
import { useLoad } from '../../progress/useLoad'
import { ErrorText, Sheet } from '../../ui'
import { mealForHour } from '../portion'
import { FROM_LIBRARY } from './editorNav'
import { savedMealUrl } from './links'
import { LogSavedMeal } from './LogSavedMeal'
import { macroLine, mealSummary } from './portions'

/** Library tab: the user's saved meals. Each opens its editor and can be logged to today from here. */
export function SavedMealList() {
  const navigate = useNavigate()
  const load = useCallback(() => nutritionApi.savedMeals(), [])
  const { data, error, loading } = useLoad('saved-meals', load)
  const [logging, setLogging] = useState<SavedMeal | null>(null)

  return (
    <div className="space-y-3">
      <Link
        to={savedMealUrl('new')}
        state={FROM_LIBRARY}
        className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm font-medium text-accent
          hover:border-accent"
      >
        <Plus size={18} aria-hidden /> New meal
      </Link>
      {error && <ErrorText>{error}</ErrorText>}
      {loading && <p className="text-muted">Loading…</p>}
      {data?.length === 0 && (
        <p className="rounded-xl border border-line p-4 text-sm text-muted">
          No saved meals yet. A saved meal is a group of foods and portions that you add to the diary in one go. Build one here,
          or tap “Save as meal” under a meal in the diary to keep what you logged there.
        </p>
      )}
      {!!data?.length && (
        <ul aria-label="Saved meals" className="divide-y divide-line rounded-xl border border-line">
          {data.map((savedMeal) => (
            <li key={savedMeal.id} className="flex items-center gap-1 pr-2">
              <Link to={savedMealUrl(savedMeal.id)} state={FROM_LIBRARY} className="min-w-0 flex-1 py-3 pr-2 pl-4 hover:bg-surface-2">
                <span className="block truncate font-medium">{savedMeal.name}</span>
                <span className="block truncate text-sm text-muted">{mealSummary(savedMeal)}</span>
                {savedMeal.totals.energy_kcal != null && (
                  <span className="block truncate text-xs text-muted">{macroLine(savedMeal.totals)}</span>
                )}
              </Link>
              <button
                type="button"
                onClick={() => setLogging(savedMeal)}
                aria-label={`Log ${savedMeal.name}`}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-accent hover:bg-surface-2"
              >
                <Plus size={22} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {logging && (
        <Sheet title={`Log ${logging.name}`} onClose={() => setLogging(null)}>
          <LogSavedMeal
            savedMeal={logging}
            date={todayIso()}
            initialMeal={mealForHour(new Date().getHours())}
            onLogged={() => navigate('/nutrition')}
            note="This adds the meal to today’s diary."
            doneLabel="Show the diary"
            editState={FROM_LIBRARY}
          />
        </Sheet>
      )}
    </div>
  )
}
