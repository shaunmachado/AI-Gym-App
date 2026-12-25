import type { Food } from '../../../types/nutrition'
import { fmtKcal } from '../portion'

/** What sets a food apart from a shop product in a list: the user's own food, or one of their recipes. */
export const foodKind = (food: Food) => (food.recipe_id != null ? 'Recipe' : food.is_custom ? 'My food' : null)

/** "Crunchy Co · My food": the brand and the kind, whichever the food has. */
export const foodDetail = (food: Food) => [food.brand, foodKind(food)].filter(Boolean).join(' · ')

/** "Greek yogurt, Alpha": the name a button says for a food. Two foods can have the same name; the brand tells them apart. */
export const nameWithBrand = (food: Pick<Food, 'name' | 'brand'>) => (food.brand ? `${food.name}, ${food.brand}` : food.name)

/** "450 kcal per 100 g" */
export const per100Label = (food: Food) => `${fmtKcal(food.per_100.energy_kcal)} kcal per 100 ${food.basis}`

/** A name that fits a sentence in a dialog: cut off after `max` characters, and with places to
 * wrap (zero-width spaces) inside a long run without spaces, which would otherwise stick out of a narrow dialog. */
export function shortName(name: string, max = 60) {
  const cut = name.length > max ? `${name.slice(0, max - 1)}…` : name
  return cut.replace(/(\S{24})(?=\S)/g, '$1\u200b')
}
