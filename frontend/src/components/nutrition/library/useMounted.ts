import { useEffect, useRef } from 'react'

/** `.current` is true while the component is on screen. An answer from the API can arrive after the
 * user has left the screen that asked for it: what it would do next (go to another screen) is checked
 * against this first, because the user is already somewhere else. */
export function useMounted() {
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}
