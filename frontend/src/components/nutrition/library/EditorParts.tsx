import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Card } from '../../ui'
import { useOpenedFromLibrary } from './editorNav'
import { type LibraryTab, libraryUrl } from './links'

/** Title of a recipe or saved-meal editor, with the arrow back to its library tab. */
export function EditorHeader({ title, tab, backLabel }: { title: string; tab: LibraryTab; backLabel: string }) {
  const navigate = useNavigate()
  const fromLibrary = useOpenedFromLibrary()
  return (
    <div className="flex items-center gap-2">
      <Link
        to={libraryUrl(tab)}
        replace
        onClick={(event) => {
          // Opened from the library, the arrow steps back to it instead of putting a second copy in history.
          if (!fromLibrary) return
          event.preventDefault()
          navigate(-1)
        }}
        aria-label={backLabel}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-2"
      >
        <ArrowLeft size={22} aria-hidden />
      </Link>
      <h1 className="min-w-0 truncate text-2xl font-bold">{title}</h1>
    </div>
  )
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="mt-1 text-sm text-red-300">
      {message}
    </p>
  ) : null
}

/** Says that the editor shows unsaved work from last time (editorDraft.ts), and offers to drop it. */
export function DraftNotice({ text, discardLabel, onDiscard }: { text: string; discardLabel: string; onDiscard: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 py-1 pr-1 pl-4 text-sm text-neutral-200">
      <p role="status" className="min-w-0 flex-1 py-2">
        {text}
      </p>
      <button type="button" onClick={onDiscard} className="h-11 shrink-0 rounded-lg px-3 font-medium text-accent hover:bg-surface-1">
        {discardLabel}
      </button>
    </div>
  )
}

/** Shown in place of the editor when what it should edit does not exist (any more). */
export function EditorNotFound({ message, tab, backText }: { message: string; tab: LibraryTab; backText: string }) {
  const navigate = useNavigate()
  const fromLibrary = useOpenedFromLibrary()
  return (
    <Card className="space-y-4">
      <p role="status" className="text-neutral-200">
        {message}
      </p>
      <Link
        to={libraryUrl(tab)}
        replace
        onClick={(event) => {
          // As the arrow of the editor: opened from the library, step back to it instead of adding a second copy.
          if (!fromLibrary) return
          event.preventDefault()
          navigate(-1)
        }}
        className="flex h-12 items-center justify-center rounded-xl border border-line text-sm font-medium text-neutral-200
          hover:border-neutral-500"
      >
        {backText}
      </Link>
    </Card>
  )
}
