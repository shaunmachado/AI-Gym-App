import { useEffect, useState } from 'react'

/** Something a form found wrong when it was sent: the id of what gets the focus, and what the summary calls it. */
export interface InvalidField {
  id: string
  label: string
}

/** The entries of `fields`, which are in the order of the screen, that have a message in `errors`. */
export function invalidAmong<K extends string>(fields: Record<K, InvalidField>, errors: Partial<Record<K, string>>): InvalidField[] {
  return (Object.keys(fields) as K[]).filter((key) => errors[key]).map((key) => fields[key])
}

/** "Not saved. Check: name, servings." For the place next to the form's button: on a phone what
 * failed is often above it, off the screen, and a tap on the button would seem to do nothing. */
export const invalidSummary = (fields: InvalidField[]) =>
  fields.length ? `Not saved. Check: ${fields.map((field) => field.label).join(', ')}.` : ''

/** For a form that checks itself when it is sent. Call the returned function with what failed, in
 * the order of the screen: the focus moves to the first of it once the form has rendered its
 * messages, so a screen reader reads the field together with what is wrong with it. */
export function useFocusFirstInvalid() {
  // A new object for each failed send, so the same field gets the focus again the next time.
  const [target, setTarget] = useState<{ id: string } | null>(null)
  useEffect(() => {
    if (target) document.getElementById(target.id)?.focus()
  }, [target])
  return (fields: InvalidField[]) => {
    if (fields[0]) setTarget({ id: fields[0].id })
  }
}
