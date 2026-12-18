import { useEffect, useState } from 'react'
import { ApiError } from '../../services/api'

interface LoadState<T> {
  key: string
  data?: T
  error?: string
}

/** Load data for `key`; reloads when the key changes or `reload()` is called.
 * `load` should be stable for a given key (wrap it in useCallback). */
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>({ key: '' })
  const [version, setVersion] = useState(0)
  const requestKey = `${key}#${version}`

  useEffect(() => {
    let active = true
    load()
      .then((data) => active && setState({ key: requestKey, data }))
      .catch((err: unknown) =>
        active && setState({ key: requestKey, error: err instanceof ApiError ? err.message : 'Could not load data' }),
      )
    return () => {
      active = false
    }
  }, [requestKey, load])

  const current = state.key === requestKey
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: !current,
    reload: () => setVersion((v) => v + 1),
  }
}
