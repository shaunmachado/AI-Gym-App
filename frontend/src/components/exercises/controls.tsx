import type { ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

/** A labelled native select, styled like TextField. */
export function SelectField({ label, id, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  id: string
  children: ReactNode
}) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <select
        id={id}
        className="h-12 w-full rounded-xl border border-line bg-surface-2 px-3 text-base text-neutral-100
          focus:border-accent focus:outline-none"
        {...props}
      >
        {children}
      </select>
    </label>
  )
}

export function TextAreaField({ label, id, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  id: string
}) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <textarea
        id={id}
        rows={4}
        className="w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-base text-neutral-100
          placeholder:text-neutral-500 focus:border-accent focus:outline-none"
        {...props}
      />
    </label>
  )
}

/** A toggle chip (aria-pressed) for filters and multi-selects. */
export function Chip({ active, onClick, children, label }: {
  active: boolean
  onClick: () => void
  children: ReactNode
  label?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3.5 py-2 text-sm transition ${
        active ? 'border-accent bg-accent/15 text-accent' : 'border-line text-neutral-300 hover:border-neutral-500'
      }`}
    >
      {children}
    </button>
  )
}

/** Small read-only pill for tags such as muscles and equipment. */
export function Tag({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'accent' }) {
  return (
    <span
      className={`inline-block rounded-full px-3 py-1 text-xs ${
        tone === 'accent' ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-neutral-300'
      }`}
    >
      {children}
    </span>
  )
}
