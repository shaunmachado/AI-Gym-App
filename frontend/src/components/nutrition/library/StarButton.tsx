import { Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { Food } from '../../../types/nutrition'
import { nameWithBrand } from './foodLabel'

const ERROR_SHOWN_MS = 6000

/** Star or unstar a food (saved foods).
 * The star changes at once. If the API refuses, it changes back and says why. `onChange` gets the
 * new state once the API has confirmed it. Taps while a call is running are ignored.
 * `onToggle` is for a parent that keeps the food and hands it on (a row that can be picked, a step
 * that can be left and come back to): it gets the new state at the tap, and the old one again if the
 * API refuses, also when this button has left the screen by then.
 * `label` is what the button calls the food: in a list, the row's name from `foodRows`, which tells rows
 * with the same name apart. */
export function StarButton({
  food,
  label = nameWithBrand(food),
  onChange,
  onToggle,
  className = '',
}: {
  food: Food
  label?: string
  onChange?: (saved: boolean) => void
  onToggle?: (saved: boolean) => void
  className?: string
}) {
  // What was chosen here, on top of the `food.is_saved` it was chosen from. Once the food itself
  // changes (the parent took the new state over, or loaded the food again) the food is right.
  const [choice, setChoice] = useState<{ id: number; from: boolean; saved: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A second tap can arrive before the busy state has rendered; the ref is set at once.
  const running = useRef(false)
  const standing = choice && choice.id === food.id && choice.from === food.is_saved ? choice : null
  if (choice && !standing) setChoice(null)
  const saved = standing ? standing.saved : food.is_saved

  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(''), ERROR_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])

  async function toggle() {
    if (running.current) return
    running.current = true
    const next = !saved
    const choose = (value: boolean) => setChoice({ id: food.id, from: food.is_saved, saved: value })
    choose(next)
    onToggle?.(next)
    setBusy(true)
    setError('')
    try {
      if (next) await nutritionApi.saveFood(food.id)
      else await nutritionApi.unsaveFood(food.id)
    } catch (err) {
      choose(!next)
      onToggle?.(!next)
      const fallback = next ? 'Could not save this food.' : 'Could not remove this food from your saved foods.'
      setError(err instanceof ApiError ? err.message : fallback)
      return
    } finally {
      running.current = false
      setBusy(false)
    }
    onChange?.(next)
  }

  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={saved}
        aria-busy={busy}
        aria-label={saved ? `Remove ${label} from saved` : `Save ${label}`}
        className={`grid h-11 w-11 place-items-center rounded-lg hover:bg-surface-2 ${saved ? 'text-amber-400' : 'text-muted'} ${
          busy ? 'animate-pulse' : ''
        }`}
      >
        <Star size={20} className={saved ? 'fill-current' : ''} aria-hidden />
      </button>
      {error && (
        <span
          role="alert"
          className="absolute top-full right-0 z-10 mt-1 w-56 max-w-[80vw] rounded-lg border border-red-500/40 bg-surface-2 px-3 py-2
            text-sm text-red-300"
        >
          {error}
        </span>
      )}
    </span>
  )
}
