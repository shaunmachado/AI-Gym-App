import type { Food } from '../../../types/nutrition'

export type LibraryTab = 'saved' | 'foods' | 'recipes' | 'meals'

export const LIBRARY_TABS: { value: LibraryTab; label: string }[] = [
  { value: 'saved', label: 'Saved' },
  { value: 'foods', label: 'My foods' },
  { value: 'recipes', label: 'Recipes' },
  { value: 'meals', label: 'Meals' },
]

/** Link to a library tab, e.g. to return to the recipe list after saving a recipe. */
export const libraryUrl = (tab: LibraryTab = 'saved') => (tab === 'saved' ? '/nutrition/library' : `/nutrition/library?tab=${tab}`)

/** Router state of the library. */
export interface LibraryState {
  /** Opened from the day view: the arrow steps back to that day instead of adding a history entry. */
  fromDay?: boolean
}

export const FROM_DAY: LibraryState = { fromDay: true }

export const recipeUrl = (id: number | 'new') => `/nutrition/recipes/${id}`
export const savedMealUrl = (id: number | 'new') => `/nutrition/meals/${id}`

/** Router state the Add food screen understands. */
export interface AddFoodState {
  /** Opened from the day view: going back returns to it instead of adding a history entry. */
  fromDay?: boolean
  /** Skip choosing: open straight on the portion step for this food (it logs to today). */
  food?: Food
}

/** `navigate(ADD_FOOD_URL, { state: logFoodState(food) })` opens the Add food screen on this food's portion step. */
export const ADD_FOOD_URL = '/nutrition/add'
export const logFoodState = (food: Food): AddFoodState => ({ food })
