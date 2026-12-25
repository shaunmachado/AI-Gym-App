import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { nutritionApi } from '../../../services/nutrition'
import type { MealType, SavedMeal } from '../../../types/nutrition'
import { useLoad } from '../../progress/useLoad'
import { Card, ErrorText } from '../../ui'
import { savedMealUrl } from './links'
import { LogSavedMeal } from './LogSavedMeal'
import { macroLine, mealSummary } from './portions'

/** The "Saved meals" way of adding food: lists the user's saved meals and logs a chosen one to the
 * given day and meal slot in one go, then calls onLogged. */
export function SavedMealPicker({ date, initialMeal, onLogged }: { date: string; initialMeal: MealType; onLogged: () => void }) {
  const load = useCallback(() => nutritionApi.savedMeals(), [])
  const { data, error, loading } = useLoad('saved-meals', load)
  const [chosen, setChosen] = useState<SavedMeal | null>(null)

  if (chosen) {
    return (
      <Card className="space-y-4">
        <h2 className="truncate text-xl font-bold">{chosen.name}</h2>
        <LogSavedMeal
          savedMeal={chosen}
          date={date}
          initialMeal={initialMeal}
          onLogged={onLogged}
          onChooseAnother={() => setChosen(null)}
        />
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-muted">Saved meals</h2>
      {error && <ErrorText>{error}</ErrorText>}
      {loading && <p className="text-sm text-muted">Loading…</p>}
      {data?.length === 0 && (
        <div className="space-y-3 rounded-xl border border-line p-4 text-sm text-muted">
          <p>No saved meals yet. A saved meal is a group of foods you often eat together, added to the diary in one go.</p>
          <Link
            to={savedMealUrl('new')}
            className="flex h-11 items-center justify-center rounded-xl border border-line text-sm font-medium text-neutral-200
              hover:border-neutral-500"
          >
            Create a meal
          </Link>
        </div>
      )}
      {!!data?.length && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {data.map((savedMeal) => (
            <li key={savedMeal.id}>
              <button
                type="button"
                onClick={() => setChosen(savedMeal)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{savedMeal.name}</span>
                  <span className="block truncate text-sm text-muted">{mealSummary(savedMeal)}</span>
                  {savedMeal.totals.energy_kcal != null && (
                    <span className="block truncate text-xs text-muted">{macroLine(savedMeal.totals)}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
