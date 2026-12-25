/** A row of toggle buttons for picking one value (big touch targets). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl border border-line bg-surface-2 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`h-10 min-w-0 flex-1 truncate rounded-lg px-2 text-sm font-medium transition ${
            option.value === value ? 'bg-accent/15 text-accent' : 'text-muted hover:text-neutral-100'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
