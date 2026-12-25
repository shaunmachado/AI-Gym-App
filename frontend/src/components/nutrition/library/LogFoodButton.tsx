import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router'
import type { Food } from '../../../types/nutrition'
import { nameWithBrand } from './foodLabel'
import { ADD_FOOD_URL, logFoodState } from './links'

/** Opens the Add food screen on this food's portion step, to log it to today.
 * `label` is what the button calls the food: in a list, the row's name from `foodRows`, which tells rows
 * with the same name apart. */
export function LogFoodButton({ food, label = nameWithBrand(food) }: { food: Food; label?: string }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate(ADD_FOOD_URL, { state: logFoodState(food) })}
      aria-label={`Log ${label}`}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-accent hover:bg-surface-2"
    >
      <Plus size={22} aria-hidden />
    </button>
  )
}
