import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { Food, FoodScope } from '../../../types/nutrition'

const DEBOUNCE_MS = 300

interface Loaded {
  key: string
  version: number
  foods?: Food[]
  error?: string
}

/** The foods of a scope that match a query, as `nutritionApi.searchFoods` lists them.
 * Typing is debounced, and an answer that arrives after the query or the scope changed is dropped.
 * `reload()` asks again and leaves the list it is replacing on screen until the new one arrives.
 * `patch()` changes one food in the loaded list, e.g. after it was starred, and `remove()` takes one
 * out: with them the list shows a change at once, before the list that `reload()` asks for is back. */
export function useFoodList(scope: FoodScope, query: string, limit: number) {
  const trimmed = query.trim()
  const key = `${scope}:${trimmed}`
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [version, setVersion] = useState(0)
  const askedFor = useRef(trimmed)

  useEffect(() => {
    let active = true
    // Only typing waits. A cleared box, another scope and a reload ask at once.
    const delay = trimmed && trimmed !== askedFor.current ? DEBOUNCE_MS : 0
    askedFor.current = trimmed
    const timer = setTimeout(() => {
      nutritionApi
        .searchFoods(trimmed, limit, scope)
        .then((foods) => active && setLoaded({ key, version, foods }))
        .catch((err: unknown) => {
          const fallback = trimmed ? 'Could not search foods' : 'Could not load foods'
          if (active) setLoaded({ key, version, error: err instanceof ApiError ? err.message : fallback })
        })
    }, delay)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key, trimmed, scope, limit, version])

  const sameList = loaded?.key === key
  const current = sameList && loaded.version === version

  return {
    /** Undefined until the list for this scope and query has arrived. */
    foods: sameList ? loaded.foods : undefined,
    error: current ? loaded.error : undefined,
    loading: !current,
    reload: () => setVersion((v) => v + 1),
    patch: (id: number, changes: Partial<Food>) =>
      setLoaded((list) =>
        list?.foods ? { ...list, foods: list.foods.map((food) => (food.id === id ? { ...food, ...changes } : food)) } : list,
      ),
    remove: (id: number) =>
      setLoaded((list) => (list?.foods ? { ...list, foods: list.foods.filter((food) => food.id !== id) } : list)),
  }
}
