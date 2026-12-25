import { BookOpen, ChevronLeft, ChevronRight, Pencil, Plus, Target, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ConfirmSheet } from '../../components/nutrition/ConfirmSheet'
import { EditEntrySheet } from '../../components/nutrition/EditEntrySheet'
import { shortName } from '../../components/nutrition/library/foodLabel'
import { FROM_DAY, libraryUrl } from '../../components/nutrition/library/links'
import { SaveAsMealButton } from '../../components/nutrition/library/SaveAsMealButton'
import { MEALS, addDays, dayLabel, fmt1, fmtKcal, formatPortion, isIsoDate } from '../../components/nutrition/portion'
import { ProgressBar } from '../../components/nutrition/ProgressBar'
import { TargetsSheet } from '../../components/nutrition/TargetsSheet'
import { useLoad } from '../../components/progress/useLoad'
import { Card, ErrorText } from '../../components/ui'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { DayLog, LogEntry, MealType } from '../../types/nutrition'
import { todayIso } from '../../utils/dates'

type Overlay = { kind: 'edit'; entry: LogEntry } | { kind: 'delete'; entry: LogEntry } | { kind: 'targets' } | null

const MACROS = [
  { key: 'protein_g', label: 'Protein' },
  { key: 'carbs_g', label: 'Carbs' },
  { key: 'fat_g', label: 'Fat' },
] as const

/** The food diary for one day: totals vs targets, then each meal's entries. */
export default function DayView() {
  const [params, setParams] = useSearchParams()
  const today = todayIso()
  const requested = params.get('date')
  const date = isIsoDate(requested) ? requested : today
  const load = useCallback(() => nutritionApi.day(date), [date])
  // The day stays on screen while it reloads after a change, so the page does not collapse and jump to the top.
  const { data, error, loading, reload } = useLoad(date, load, { keepOnReload: true })
  const [overlay, setOverlay] = useState<Overlay>(null)

  const goTo = (next: string) => setParams(next === today ? {} : { date: next })
  const done = () => {
    setOverlay(null)
    reload()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Food</h1>
        <div className="flex gap-2">
          <Link
            to={libraryUrl()}
            state={FROM_DAY}
            className="flex h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-medium text-neutral-200"
          >
            <BookOpen size={18} aria-hidden /> My foods
          </Link>
          <button
            onClick={() => data && setOverlay({ kind: 'targets' })}
            disabled={!data}
            className="flex h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-medium text-neutral-200 disabled:opacity-50"
          >
            <Target size={18} aria-hidden /> Targets
          </button>
        </div>
      </div>

      <nav aria-label="Day" className="flex items-center gap-2">
        <button
          onClick={() => goTo(addDays(date, -1))}
          aria-label="Previous day"
          className="grid h-12 w-12 place-items-center rounded-xl border border-line text-neutral-200"
        >
          <ChevronLeft size={22} aria-hidden />
        </button>
        <p className="flex-1 text-center font-semibold" aria-live="polite">
          {dayLabel(date, today)}
        </p>
        {date !== today && (
          <button onClick={() => goTo(today)} className="h-12 rounded-xl px-3 text-sm font-medium text-accent">
            Today
          </button>
        )}
        <button
          onClick={() => goTo(addDays(date, 1))}
          aria-label="Next day"
          className="grid h-12 w-12 place-items-center rounded-xl border border-line text-neutral-200"
        >
          <ChevronRight size={22} aria-hidden />
        </button>
      </nav>

      {error && <ErrorText>{error}</ErrorText>}
      {loading && !data && <p className="text-muted">Loading…</p>}
      {data && (
        <>
          <DayTotals day={data} onSetTargets={() => setOverlay({ kind: 'targets' })} />
          {MEALS.map(({ value, label }) => (
            <MealCard
              key={value}
              meal={value}
              label={label}
              date={date}
              day={data}
              onEdit={(entry) => setOverlay({ kind: 'edit', entry })}
              onDelete={(entry) => setOverlay({ kind: 'delete', entry })}
            />
          ))}
        </>
      )}

      {overlay?.kind === 'targets' && data && (
        <TargetsSheet targets={data.targets} onClose={() => setOverlay(null)} onSaved={done} />
      )}
      {overlay?.kind === 'edit' && (
        <EditEntrySheet
          entry={overlay.entry}
          onClose={() => setOverlay(null)}
          onSaved={done}
          onDelete={() => setOverlay({ kind: 'delete', entry: overlay.entry })}
        />
      )}
      {overlay?.kind === 'delete' && (
        <ConfirmSheet
          title="Delete entry?"
          message={`Remove ${shortName(overlay.entry.food_name)} from this day?`}
          confirmLabel="Delete"
          onConfirm={async () => {
            // An entry that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteEntry(overlay.entry.id).catch((err: unknown) => {
              if (!(err instanceof ApiError && err.status === 404)) throw err
            })
            done()
          }}
          onClose={() => setOverlay(null)}
        />
      )}
    </div>
  )
}

function DayTotals({ day, onSetTargets }: { day: DayLog; onSetTargets: () => void }) {
  const eaten = day.totals.energy_kcal ?? 0
  const target = day.targets.energy_kcal
  const left = target == null ? null : Math.round(target - eaten)

  return (
    <Card className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Eaten</p>
          <p className="text-3xl font-bold" data-testid="kcal-eaten">
            {fmtKcal(eaten)}
            <span className="ml-1 text-base font-normal text-muted">
              {target == null ? 'kcal' : `/ ${fmtKcal(target)} kcal`}
            </span>
          </p>
        </div>
        {left != null && (
          <p className={`text-right text-sm ${left < 0 ? 'text-amber-400' : 'text-muted'}`} data-testid="kcal-left">
            <span className="block text-xl font-semibold text-neutral-100">{fmtKcal(Math.abs(left))}</span>
            {left < 0 ? 'kcal over' : 'kcal left'}
          </p>
        )}
      </div>
      {target != null ? (
        <ProgressBar label="Calories" value={eaten} target={target} big />
      ) : (
        <button onClick={onSetTargets} className="text-sm font-medium text-accent">
          Set a daily calorie target
        </button>
      )}
      <div className="grid grid-cols-3 gap-3">
        {MACROS.map(({ key, label }) => {
          const value = day.totals[key] ?? 0
          const goal = day.targets[key]
          return (
            <div key={key} className="space-y-1.5">
              <p className="text-xs text-muted">{label}</p>
              <p className="text-sm font-semibold" data-testid={`total-${key}`}>
                {fmt1(value)}
                <span className="font-normal text-muted">{goal == null ? ' g' : ` / ${goal} g`}</span>
              </p>
              <ProgressBar label={label} value={value} target={goal} />
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function MealCard({
  meal,
  label,
  date,
  day,
  onEdit,
  onDelete,
}: {
  meal: MealType
  label: string
  date: string
  day: DayLog
  onEdit: (entry: LogEntry) => void
  onDelete: (entry: LogEntry) => void
}) {
  const entries = day.entries.filter((e) => e.meal === meal)
  const kcal = day.meals.find((m) => m.meal === meal)?.nutrients.energy_kcal ?? 0

  return (
    <Card className="space-y-3 p-4">
      <section aria-label={label} className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">{label}</h2>
          {entries.length > 0 && <span className="text-sm text-muted">{fmtKcal(kcal)} kcal</span>}
        </div>
        {entries.length === 0 ? (
          <p className="text-sm text-muted">Nothing logged yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-2 py-2.5">
                <button onClick={() => onEdit(entry)} className="min-w-0 flex-1 text-left">
                  <p className="truncate font-medium">{entry.food_name}</p>
                  <p className="truncate text-sm text-muted">
                    {[entry.brand, formatPortion(entry)].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs text-muted">
                    P {fmt1(entry.nutrients.protein_g)} · C {fmt1(entry.nutrients.carbs_g)} · F {fmt1(entry.nutrients.fat_g)}
                  </p>
                </button>
                <span className="shrink-0 text-sm font-semibold">{fmtKcal(entry.nutrients.energy_kcal)} kcal</span>
                <button
                  onClick={() => onEdit(entry)}
                  aria-label={`Edit ${entry.food_name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                >
                  <Pencil size={18} aria-hidden />
                </button>
                <button
                  onClick={() => onDelete(entry)}
                  aria-label={`Delete ${entry.food_name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-red-300"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Link
          to={`/nutrition/add?meal=${meal}&date=${date}`}
          state={{ fromDay: true }}
          aria-label={`Add food to ${label.toLowerCase()}`}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm font-medium text-accent
            hover:border-accent"
        >
          <Plus size={18} aria-hidden /> Add food
        </Link>
        {entries.length > 0 && <SaveAsMealButton date={date} meal={meal} mealLabel={label} entries={entries} />}
      </section>
    </Card>
  )
}
