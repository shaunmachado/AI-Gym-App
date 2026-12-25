import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { LogSavedMealResult, MealType, SavedMeal } from '../../../types/nutrition'
import { Button, ErrorText, SecondaryButton } from '../../ui'
import { MEALS, fmtKcal, mealLabel } from '../portion'
import { Segmented } from '../Segmented'
import type { EditorState } from './editorNav'
import { savedMealUrl } from './links'
import { itemProblem, macroLine, portionText, problemText } from './portions'
import { useMounted } from './useMounted'

const countItems = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`

/** A saved meal's items, the meal slot, and one button that logs every available item to that day.
 * `onLogged` runs once the user has nothing left to read: at once when everything was logged,
 * after they have seen the skipped items otherwise. */
export function LogSavedMeal({
  savedMeal,
  date,
  initialMeal,
  onLogged,
  note,
  doneLabel = 'Continue',
  onChooseAnother,
  editState,
}: {
  savedMeal: SavedMeal
  date: string
  initialMeal: MealType
  onLogged: () => void
  /** A line above the items, e.g. which day the meal goes to. */
  note?: string
  doneLabel?: string
  /** Offer to pick a different meal, until this one is logged. */
  onChooseAnother?: () => void
  /** Router state for "Edit this meal": FROM_LIBRARY where this is shown inside the library. */
  editState?: EditorState
}) {
  const [meal, setMeal] = useState(initialMeal)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<LogSavedMealResult | null>(null)
  const mounted = useMounted()
  const unavailable = savedMeal.items.filter((item) => !item.available).length
  const loggable = unavailable < savedMeal.items.length

  async function log() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const logged = await nutritionApi.logSavedMeal(savedMeal.id, { eaten_on: date, meal })
      // The user left while it was being logged: they are somewhere else, and `onLogged` would take them away from there.
      if (!mounted.current) return
      if (logged.skipped.length === 0) onLogged()
      else setResult(logged)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not log the meal')
      setBusy(false)
    }
  }

  if (result) {
    return (
      <div className="space-y-4">
        <p role="status" className="font-medium">
          Added {countItems(result.entries.length)} to {mealLabel(meal)}.
        </p>
        <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-200">
          <p className="flex gap-2">
            <TriangleAlert size={18} className="shrink-0" aria-hidden />
            <span>{result.skipped.length === 1 ? '1 item was skipped:' : `${result.skipped.length} items were skipped:`}</span>
          </p>
          <ul aria-label="Skipped items" className="space-y-1">
            {result.skipped.map((skipped, index) => (
              <li key={index} className="break-words">
                <span className="font-medium">{skipped.food_name}</span>: {skipped.reason}
              </li>
            ))}
          </ul>
        </div>
        <Button onClick={onLogged}>{doneLabel}</Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {note && <p className="text-sm text-muted">{note}</p>}
      <ul aria-label="Items in this meal" className="divide-y divide-line rounded-xl border border-line">
        {savedMeal.items.map((item) => {
          const problem = itemProblem(item)
          return (
            <li key={item.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`truncate font-medium ${problem ? 'text-muted' : ''}`}>{item.food_name}</p>
                <p className="truncate text-sm text-muted">{[portionText(item), item.brand].filter(Boolean).join(' · ')}</p>
                {problem && (
                  <p className="mt-1 flex gap-1.5 text-xs text-amber-200">
                    <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
                    <span>Unavailable: {problemText(problem, item)}</span>
                  </p>
                )}
              </div>
              {!problem && <span className="shrink-0 text-sm font-semibold">{fmtKcal(item.nutrients.energy_kcal)} kcal</span>}
            </li>
          )
        })}
      </ul>

      {loggable ? (
        <>
          <div className="space-y-1 text-sm text-muted">
            {unavailable > 0 && (
              <p>{unavailable === 1 ? '1 item is' : `${unavailable} items are`} unavailable and will be skipped.</p>
            )}
            <p>
              Total: {fmtKcal(savedMeal.totals.energy_kcal)} kcal · {macroLine(savedMeal.totals)}
            </p>
          </div>
          <Segmented label="Meal" value={meal} options={MEALS} onChange={(next) => !busy && setMeal(next)} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button onClick={log} disabled={busy}>
            {busy ? 'Adding…' : `Add to ${mealLabel(meal)}`}
          </Button>
        </>
      ) : (
        <div role="status" className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-200">
          <p>
            {savedMeal.items.length === 0
              ? 'This meal cannot be logged because it has no items.'
              : 'This meal cannot be logged because none of its items are available right now.'}{' '}
            Edit the meal to put other foods in it.
          </p>
          <Link
            to={savedMealUrl(savedMeal.id)}
            state={editState}
            className="flex h-11 items-center justify-center rounded-xl border border-line text-sm font-medium text-neutral-200
              hover:border-neutral-500"
          >
            Edit this meal
          </Link>
        </div>
      )}

      {onChooseAnother && (
        <SecondaryButton onClick={onChooseAnother} disabled={busy} className="h-12 w-full">
          Choose a different meal
        </SecondaryButton>
      )}
    </div>
  )
}
