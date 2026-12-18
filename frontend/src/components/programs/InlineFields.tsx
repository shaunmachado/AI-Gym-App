import { useState, type KeyboardEvent } from 'react'

const inputClass =
  'h-11 w-full rounded-lg border border-line bg-surface-2 px-2 text-center text-base text-neutral-100 ' +
  'focus:border-accent focus:outline-none disabled:opacity-60'

function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Enter') event.currentTarget.blur()
}

/**
 * A number input that saves when it loses focus (or on Enter) and only if the value changed.
 * Remount it (via `key`) when the saved value changes so it shows the server's value.
 */
export function InlineNumber({ label, value, onCommit, min = 0, max, allowEmpty = false, disabled, suffix }: {
  label: string
  value: number | null
  onCommit: (value: number | null) => void
  min?: number
  max?: number
  allowEmpty?: boolean
  disabled?: boolean
  suffix?: string
}) {
  const [text, setText] = useState(value === null ? '' : String(value))

  function commit() {
    const trimmed = text.trim()
    if (trimmed === '') {
      if (allowEmpty && value !== null) onCommit(null)
      else setText(value === null ? '' : String(value))
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
      setText(value === null ? '' : String(value))
      return
    }
    if (parsed !== value) onCommit(parsed)
  }

  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[11px] tracking-wide text-muted uppercase">
        {label}
        {suffix && <span className="normal-case"> ({suffix})</span>}
      </span>
      <input
        aria-label={label}
        inputMode="numeric"
        className={inputClass}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={blurOnEnter}
      />
    </label>
  )
}

/** A text input that saves on blur / Enter when changed. Empty text saves as null unless `required`. */
export function InlineText({ label, value, onCommit, placeholder, required = false, disabled, className = '' }: {
  label: string
  value: string | null
  onCommit: (value: string | null) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  className?: string
}) {
  const [text, setText] = useState(value ?? '')

  function commit() {
    const trimmed = text.trim()
    if (required && trimmed === '') {
      setText(value ?? '')
      return
    }
    const next = trimmed === '' ? null : trimmed
    if (next !== value) onCommit(next)
  }

  return (
    <input
      aria-label={label}
      placeholder={placeholder}
      value={text}
      disabled={disabled}
      maxLength={required ? 120 : 2000}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={blurOnEnter}
      className={`h-11 w-full rounded-lg border border-transparent bg-transparent px-2 text-neutral-100
        placeholder:text-neutral-500 hover:border-line focus:border-accent focus:bg-surface-2 focus:outline-none
        disabled:opacity-60 ${className}`}
    />
  )
}
