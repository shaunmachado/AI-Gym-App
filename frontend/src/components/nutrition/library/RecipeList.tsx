import { Plus } from 'lucide-react'
import { useCallback } from 'react'
import { Link, useNavigate } from 'react-router'
import { nutritionApi } from '../../../services/nutrition'
import { useLoad } from '../../progress/useLoad'
import { ErrorText } from '../../ui'
import { fmt1, fmtKcal } from '../portion'
import { FROM_LIBRARY } from './editorNav'
import { ADD_FOOD_URL, logFoodState, recipeUrl } from './links'
import { macroLine } from './portions'

/** Library tab: the user's recipes. Each opens its editor and can be logged like any food. */
export function RecipeList() {
  const navigate = useNavigate()
  const load = useCallback(() => nutritionApi.recipes(), [])
  const { data, error, loading } = useLoad('recipes', load)

  return (
    <div className="space-y-3">
      <Link
        to={recipeUrl('new')}
        state={FROM_LIBRARY}
        className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm font-medium text-accent
          hover:border-accent"
      >
        <Plus size={18} aria-hidden /> New recipe
      </Link>
      {error && <ErrorText>{error}</ErrorText>}
      {loading && <p className="text-muted">Loading…</p>}
      {data?.length === 0 && (
        <p className="rounded-xl border border-line p-4 text-sm text-muted">
          No recipes yet. A recipe turns the ingredients of a dish you cook into one food with a number of servings, so you can
          log a serving without entering every ingredient again.
        </p>
      )}
      {!!data?.length && (
        <ul aria-label="Recipes" className="divide-y divide-line rounded-xl border border-line">
          {data.map((recipe) => (
            <li key={recipe.id} className="flex items-center gap-1 pr-2">
              <Link to={recipeUrl(recipe.id)} state={FROM_LIBRARY} className="min-w-0 flex-1 py-3 pr-2 pl-4 hover:bg-surface-2">
                <span className="block truncate font-medium">{recipe.name}</span>
                <span className="block truncate text-sm text-muted">
                  {fmt1(recipe.servings)} {recipe.servings === 1 ? 'serving' : 'servings'} · {fmtKcal(recipe.per_serving.energy_kcal)}{' '}
                  kcal per serving
                </span>
                <span className="block truncate text-xs text-muted">{macroLine(recipe.per_serving)}</span>
              </Link>
              <button
                type="button"
                onClick={() => navigate(ADD_FOOD_URL, { state: logFoodState(recipe.food) })}
                aria-label={`Log ${recipe.name}`}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-accent hover:bg-surface-2"
              >
                <Plus size={22} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
