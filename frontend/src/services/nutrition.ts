import type {
  DayLog,
  Food,
  FoodCreate,
  FoodScope,
  FoodUpdate,
  LogEntry,
  LogEntryCreate,
  LogEntryUpdate,
  LogSavedMeal,
  LogSavedMealResult,
  NutritionSummary,
  Recipe,
  RecipeWrite,
  SavedMeal,
  SavedMealFromLog,
  SavedMealWrite,
  Targets,
} from '../types/nutrition'
import { request } from './api'
import { toQuery } from './query'

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const nutritionApi = {
  /** 404 when no product has this code, 503 when Open Food Facts is unavailable. */
  foodByBarcode: (barcode: string) => request<Food>(`/nutrition/foods/barcode/${encodeURIComponent(barcode)}`),
  /** Scope 'all' without a query: the user's recently logged foods. Any other scope without a
   * query: everything in that scope, by name. The scope is only sent when it is not 'all'. */
  searchFoods: (q = '', limit = 20, scope: FoodScope = 'all') =>
    request<Food[]>(`/nutrition/foods${toQuery({ q: q.trim(), limit, scope: scope === 'all' ? undefined : scope })}`),
  food: (id: number) => request<Food>(`/nutrition/foods/${id}`),
  createFood: (food: FoodCreate) => request<Food>('/nutrition/foods', json('POST', food)),
  updateFood: (id: number, changes: FoodUpdate) => request<Food>(`/nutrition/foods/${id}`, json('PATCH', changes)),
  deleteFood: (id: number) => request<void>(`/nutrition/foods/${id}`, { method: 'DELETE' }),
  /** Star a food; returns it with is_saved true. */
  saveFood: (id: number) => request<Food>(`/nutrition/foods/${id}/saved`, { method: 'PUT' }),
  unsaveFood: (id: number) => request<void>(`/nutrition/foods/${id}/saved`, { method: 'DELETE' }),

  recipes: () => request<Recipe[]>('/nutrition/recipes'),
  recipe: (id: number) => request<Recipe>(`/nutrition/recipes/${id}`),
  createRecipe: (recipe: RecipeWrite) => request<Recipe>('/nutrition/recipes', json('POST', recipe)),
  /** Replaces the whole recipe, ingredient list included. */
  updateRecipe: (id: number, recipe: RecipeWrite) => request<Recipe>(`/nutrition/recipes/${id}`, json('PUT', recipe)),
  deleteRecipe: (id: number) => request<void>(`/nutrition/recipes/${id}`, { method: 'DELETE' }),

  savedMeals: () => request<SavedMeal[]>('/nutrition/saved-meals'),
  savedMeal: (id: number) => request<SavedMeal>(`/nutrition/saved-meals/${id}`),
  createSavedMeal: (meal: SavedMealWrite) => request<SavedMeal>('/nutrition/saved-meals', json('POST', meal)),
  /** Save what is logged in one meal slot of a day as a reusable meal. 422 when nothing in it can be saved. */
  saveMealFromLog: (body: SavedMealFromLog) => request<SavedMeal>('/nutrition/saved-meals/from-log', json('POST', body)),
  /** Replaces the name and the item list. */
  updateSavedMeal: (id: number, meal: SavedMealWrite) => request<SavedMeal>(`/nutrition/saved-meals/${id}`, json('PUT', meal)),
  deleteSavedMeal: (id: number) => request<void>(`/nutrition/saved-meals/${id}`, { method: 'DELETE' }),
  /** Logs every available item to a day and meal slot; unavailable ones come back in `skipped`. */
  logSavedMeal: (id: number, body: LogSavedMeal) =>
    request<LogSavedMealResult>(`/nutrition/saved-meals/${id}/log`, json('POST', body)),

  day: (date: string) => request<DayLog>(`/nutrition/log${toQuery({ date })}`),
  addEntry: (entry: LogEntryCreate) => request<LogEntry>('/nutrition/log', json('POST', entry)),
  updateEntry: (id: number, changes: LogEntryUpdate) => request<LogEntry>(`/nutrition/log/${id}`, json('PATCH', changes)),
  deleteEntry: (id: number) => request<void>(`/nutrition/log/${id}`, { method: 'DELETE' }),

  /** `end` is the last day, as the device's date: left out, the API would use the server's UTC date. */
  summary: (end: string, days = 7) => request<NutritionSummary>(`/nutrition/summary${toQuery({ days, end })}`),
  targets: () => request<Targets>('/nutrition/targets'),
  setTargets: (targets: Targets) => request<Targets>('/nutrition/targets', json('PUT', targets)),
}
