import { useContext, useState } from 'react'
import { AuthContext } from '../../../stores/auth-context'

// What is typed into the recipe or saved-meal editor and not saved yet. Leaving the editor (the phone's
// Back button, the arrow, the tab bar, a reload) would throw it away, and nothing can stop a Back, so
// it is kept here instead and put back when the editor is opened again. sessionStorage: it lasts as
// long as the browser tab and is never sent anywhere. It does not outlast the session either: signing
// out, or a session that ends by itself, drops every draft, and a user who signs in drops the drafts
// anyone else left behind (`forgetEditorDrafts`).

const PREFIX = 'nutrition-draft:'
const VERSION = 1

interface Stored {
  v: number
  /** The `updated_at` of what was being edited, null for something new. */
  base: string | null
  /** The editor's form, as JSON. */
  form: string
}

export interface EditorDraft<T> {
  /** What was kept from last time, read once when the editor opened; null when there was nothing. */
  kept: T | null
  /** Keep the form (as JSON), or nothing (null) when it is as the editor started. */
  keep: (form: string | null) => void
  /** The work is saved, deleted or given up: drop what was kept, and keep nothing more from this editor. */
  forget: () => void
}

function openDraft<T>(key: string, base: string | null, isForm: (value: unknown) => value is T): EditorDraft<T> {
  let closed = false
  // Storage can be switched off or full: the editor then works as it did without a draft.
  const remove = () => {
    try {
      sessionStorage.removeItem(key)
    } catch {
      // nothing was kept
    }
  }
  let kept: T | null = null
  try {
    const raw = sessionStorage.getItem(key)
    if (raw != null) {
      const stored = JSON.parse(raw) as Partial<Stored> | null
      const form: unknown = stored?.v === VERSION && typeof stored.form === 'string' ? JSON.parse(stored.form) : null
      // Changes made to an older version of what is saved now (it was saved somewhere else since) would undo that save.
      if (stored?.base === base && isForm(form)) kept = form
    }
  } catch {
    kept = null
  }
  if (kept == null) remove()
  return {
    kept,
    keep(form) {
      if (closed) return
      if (form == null) return remove()
      try {
        sessionStorage.setItem(key, JSON.stringify({ v: VERSION, base, form } satisfies Stored))
      } catch {
        // not kept
      }
    },
    forget() {
      closed = true
      remove()
    },
  }
}

/** Drop the drafts of every editor and every user. For when the session ends: what someone typed and did
 * not save is not left in the browser tab for whoever uses it next. A reload does not end the session.
 * With `exceptUserId`, that user's drafts stay: for when it is known who the tab belongs to now. */
export function forgetEditorDrafts(exceptUserId?: number) {
  const theirs = exceptUserId == null ? null : `${PREFIX}${exceptUserId}:`
  try {
    // From the end: removing a key moves the ones after it up.
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key?.startsWith(PREFIX) && !(theirs && key.startsWith(theirs))) sessionStorage.removeItem(key)
    }
  } catch {
    // Storage is switched off: nothing was kept.
  }
}

/** The draft of one editor: `name` says what is edited ("recipe:new", "recipe:3"), `base` is its
 * `updated_at` (null for something new) and `isForm` checks that what was kept is a form of this editor.
 * Each user has their own drafts. */
export function useEditorDraft<T>(name: string, base: string | null, isForm: (value: unknown) => value is T): EditorDraft<T> {
  const userId = useContext(AuthContext)?.user?.id ?? 0
  const [draft] = useState(() => openDraft(`${PREFIX}${userId}:${name}`, base, isForm))
  return draft
}
