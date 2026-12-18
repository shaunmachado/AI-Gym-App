import type { ScheduleType } from '../../types/program'

const SCHEDULES: { value: ScheduleType; label: string; hint: string }[] = [
  { value: 'weekly', label: 'Weekly', hint: 'Days tied to weekdays' },
  { value: 'rotating', label: 'Rotating', hint: 'Next day in order, any weekday' },
]

/** Weekly or rotating schedule picker. */
export function ScheduleToggle({ value, onChange, disabled }: {
  value: ScheduleType
  onChange: (value: ScheduleType) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label="Schedule" className="grid grid-cols-2 gap-2">
      {SCHEDULES.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={`rounded-xl border px-3 py-2 text-left transition disabled:opacity-50 ${
            value === option.value ? 'border-accent bg-accent/10' : 'border-line hover:border-neutral-500'
          }`}
        >
          <span className={`block text-sm font-semibold ${value === option.value ? 'text-accent' : ''}`}>
            {option.label}
          </span>
          <span className="block text-xs text-muted">{option.hint}</span>
        </button>
      ))}
    </div>
  )
}
