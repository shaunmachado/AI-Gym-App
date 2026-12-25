import type { Food } from '../../../types/nutrition'
import { fmtKcal } from '../portion'

/** What sets a food apart from a shop product in a list: the user's own food, or one of their recipes. */
export const foodKind = (food: Food) => (food.recipe_id != null ? 'Recipe' : food.is_custom ? 'My food' : null)

/** "Crunchy Co · My food": the brand and the kind, whichever the food has. */
export const foodDetail = (food: Food) => [food.brand, foodKind(food)].filter(Boolean).join(' · ')

/** "Greek yogurt, Alpha": the name a button says for a food. Two foods can have the same name; the brand tells them apart.
 * In a list, where two foods can have the same brand as well (or none), use the row's name from `foodRows`. */
export const nameWithBrand = (food: Pick<Food, 'name' | 'brand'>) => (food.brand ? `${food.name}, ${food.brand}` : food.name)

/** A food as a row of a list on screen. */
export interface FoodRow {
  food: Food
  /** What the row's buttons call the food: `nameWithBrand`. When another row of the list is called the same,
   * the row's place in the list goes along, "Greek yogurt, Alpha, row 3", as it does for the rows of a recipe
   * or a meal (PortionListEditor). */
  label: string
  /** Only when other rows are called the same: where this one is, in the list and among those rows. */
  same?: { row: number; place: number; count: number }
}

// A screen reader does not say capitals or extra spaces, so they do not tell two names apart.
const spoken = (food: Food) => nameWithBrand(food).replace(/\s+/g, ' ').trim().toLowerCase()

/** The foods of a list as its rows, each with a name for its buttons that no other row has. A food whose
 * name and brand are its own in the list keeps the plain `nameWithBrand`. */
export function foodRows(foods: Food[]): FoodRow[] {
  const names = foods.map(spoken)
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  const seen = new Map<string, number>()
  return foods.map((food, index) => {
    const count = counts.get(names[index]) ?? 1
    if (count < 2) return { food, label: nameWithBrand(food) }
    const place = (seen.get(names[index]) ?? 0) + 1
    seen.set(names[index], place)
    return { food, label: `${nameWithBrand(food)}, row ${index + 1}`, same: { row: index + 1, place, count } }
  })
}

/** "450 kcal per 100 g" */
export const per100Label = (food: Food) => `${fmtKcal(food.per_100.energy_kcal)} kcal per 100 ${food.basis}`

/** A name that fits a sentence in a dialog: cut off after `max` characters, and with places to
 * wrap (zero-width spaces) inside a long run without spaces, which would otherwise stick out of a narrow dialog. */
export function shortName(name: string, max = 60) {
  const cut = name.length > max ? `${name.slice(0, max - 1)}…` : name
  return cut.replace(/(\S{24})(?=\S)/g, '$1\u200b')
}
