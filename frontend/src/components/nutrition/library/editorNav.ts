import { useLocation, useNavigate } from 'react-router'
import { ApiError } from '../../../services/api'
import { type LibraryTab, libraryUrl } from './links'

/** Router state of the recipe and saved-meal editors. */
export interface EditorState {
  /** Opened from the library list: going back returns to it instead of adding a history entry. */
  fromLibrary?: boolean
}

export const FROM_LIBRARY: EditorState = { fromLibrary: true }

export const useOpenedFromLibrary = () => (useLocation().state as EditorState | null)?.fromLibrary === true

/** Leave an editor for its library tab after saving or deleting. Opened from the library, that tab is
 * one step back in history: returning to it, not adding a second copy, lets the phone's Back button
 * leave the library. Opened directly, the tab takes the editor's place. */
export function useLeaveEditor(tab: LibraryTab) {
  const navigate = useNavigate()
  const fromLibrary = useOpenedFromLibrary()
  return () => (fromLibrary ? navigate(-1) : navigate(libraryUrl(tab), { replace: true }))
}

/** For a load or a delete: a 404 gives null (not found, or already gone) instead of an error. */
export function nullWhenMissing(err: unknown): null {
  if (err instanceof ApiError && err.status === 404) return null
  throw err
}
