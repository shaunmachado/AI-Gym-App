import { Pencil, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Food, MealType } from '../../types/nutrition'
import { Button, ErrorText, SecondaryButton } from '../ui'
import { recipeUrl } from './library/links'
import { StarButton } from './library/StarButton'
import { OpenFoodFactsCredit } from './OpenFoodFactsCredit'
import {
  MEALS,
  NUTRIENT_KEYS,
  NUTRIENT_LABELS,
  defaultPortion,
  fmt1,
  mealLabel,
  missingCore,
  nutrientUnit,
  parseQuantity,
  portionAmount,
  scaleNutrients,
} from './portion'
import { PortionPicker, type PortionValue } from './PortionPicker'
import { Segmented } from './Segmented'

/** Pick how much of a food was eaten and log it to a meal. The food can be starred here too. */
export function FoodPortion({
  food,
  date,
  initialMeal,
  onLogged,
  onFix,
  onStar,
}: {
  food: Food
  date: string
  initialMeal: MealType
  onLogged: () => void
  onFix: () => void
  /** The food was starred or unstarred here (or the API refused and it is as before again): for the caller that keeps the food. */
  onStar?: (saved: boolean) => void
}) {
  const start = defaultPortion(food)
  const [portion, setPortion] = useState<PortionValue>({ quantity: String(start.quantity), unit: start.unit })
  const [meal, setMeal] = useState(initialMeal)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const quantity = parseQuantity(portion.quantity)
  const missing = missingCore(food.per_100)
  const loggable = food.per_100.energy_kcal != null
  const valid = quantity != null && portionAmount(food, quantity, portion.unit) != null

  async function add() {
    if (quantity == null) return
    setSaving(true)
    setError('')
    try {
      await nutritionApi.addEntry({ food_id: food.id, eaten_on: date, meal, quantity, unit: portion.unit })
      onLogged()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the food')
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        {food.image_url && (
          <img src={food.image_url} alt="" className="h-20 w-20 shrink-0 rounded-xl bg-white object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold break-words">{food.name}</h2>
          {food.brand && <p className="truncate text-muted">{food.brand}</p>}
          {food.recipe_id != null && (
            <p className="mt-1">
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Recipe</span>
            </p>
          )}
          {food.serving_size != null && (
            <p className="text-sm text-muted">
              Serving: {food.serving_label ? `${food.serving_label}, ` : ''}
              {fmt1(food.serving_size)} {food.basis}
            </p>
          )}
          {food.recipe_id != null && (
            <Link to={recipeUrl(food.recipe_id)} className="inline-flex h-11 items-center gap-1.5 text-sm font-medium text-accent">
              <Pencil size={16} aria-hidden /> Edit recipe
            </Link>
          )}
        </div>
        <StarButton food={food} onToggle={onStar} className="-mt-2 -mr-2" />
      </div>

      {!food.complete && (
        <div role="status" className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm">
          <p className="flex gap-2 text-amber-200">
            <TriangleAlert size={18} className="shrink-0" aria-hidden />
            <span>
              This {food.recipe_id != null ? 'recipe' : 'product'} is missing {missing.join(', ')}.{' '}
              {loggable ? 'Its totals will leave those out.' : 'It cannot be logged without calories.'}
            </span>
          </p>
          {/* A recipe is put right in its own editor, not by saving a copy as a hand-entered food. */}
          {!food.is_custom && food.recipe_id == null && (
            <SecondaryButton onClick={onFix} className="w-full">
              Fix and save as my food
            </SecondaryButton>
          )}
        </div>
      )}

      <details className="rounded-xl border border-line px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Per 100 {food.basis}</summary>
        <dl className="mt-2 divide-y divide-line">
          {NUTRIENT_KEYS.filter((key) => food.per_100[key] != null).map((key) => (
            <div key={key} className="flex justify-between py-1.5">
              <dt className="text-muted">{NUTRIENT_LABELS[key]}</dt>
              <dd>
                {fmt1(food.per_100[key])} {nutrientUnit(key)}
              </dd>
            </div>
          ))}
        </dl>
      </details>

      {loggable && (
        <>
          <PortionPicker
            food={food}
            servingLabel={food.serving_label}
            value={portion}
            onChange={setPortion}
            preview={(amount) => scaleNutrients(food.per_100, amount)}
          />
          <Segmented label="Meal" value={meal} options={MEALS} onChange={setMeal} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button onClick={add} disabled={!valid || saving}>
            {saving ? 'Adding…' : `Add to ${mealLabel(meal)}`}
          </Button>
        </>
      )}

      {food.source === 'open_food_facts' && <OpenFoodFactsCredit />}
    </div>
  )
}
