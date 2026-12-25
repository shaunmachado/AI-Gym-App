import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router'
import type { Food } from '../../../types/nutrition'
import { nameWithBrand } from './foodLabel'
import { ADD_FOOD_URL, logFoodState } from './links'

/** Opens the Add food screen on this food's portion step, to log it to today. */
export function LogFoodButton({ food }: { food: Food }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => navigate(ADD_FOOD_URL, { state: logFoodState(food) })}
      aria-label={`Log ${nameWithBrand(food)}`}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-accent hover:bg-surface-2"
    >
      <Plus size={22} aria-hidden />
    </button>
  )
}
