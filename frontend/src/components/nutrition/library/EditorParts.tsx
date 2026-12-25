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

/** Shown in place of the editor when what it should edit does not exist (any more). */
export function EditorNotFound({ message, tab, backText }: { message: string; tab: LibraryTab; backText: string }) {
  return (
    <Card className="space-y-4">
      <p role="status" className="text-neutral-200">
        {message}
      </p>
      <Link
        to={libraryUrl(tab)}
        replace
        className="flex h-12 items-center justify-center rounded-xl border border-line text-sm font-medium text-neutral-200
          hover:border-neutral-500"
      >
        {backText}
      </Link>
    </Card>
  )
}
