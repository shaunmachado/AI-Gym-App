import { Scale, Trash2 } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisProps, CHART, tooltipProps } from '../../components/progress/chartTheme'
import { ChartCard, EmptyState, Loadable, StatCard } from '../../components/progress/ProgressUi'
import { useLoad } from '../../components/progress/useLoad'
import { Button, Card, ErrorText, TextField } from '../../components/ui'
import { analyticsApi, bodyApi, formatLongDate, formatNumber, formatShortDate } from '../../services/analytics'
import { ApiError } from '../../services/api'
import { useAuth } from '../../stores/auth-context'
import type { LengthUnit, WeightUnit } from '../../types/api'
import type { BodyMeasurement, BodyMeasurementInput, TimeRange } from '../../types/analytics'
import { parseOptionalNumber } from './progressData'

const LENGTH_FIELDS = ['waist', 'chest', 'arm', 'thigh'] as const
type Fields = Record<'body_weight' | 'body_fat_pct' | (typeof LENGTH_FIELDS)[number] | 'notes', string>
const EMPTY: Fields = { body_weight: '', body_fat_pct: '', waist: '', chest: '', arm: '', thigh: '', notes: '' }

function UnitToggle<T extends string>({ value, options, onChange, label }: {
  value: T
  options: T[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex h-12 rounded-xl border border-line bg-surface-2 p-1">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`rounded-lg px-3 text-sm ${value === option ? 'bg-accent text-black' : 'text-muted'}`}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

function MeasurementForm({ onSaved }: { onSaved: () => void }) {
  const { user } = useAuth()
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(user?.profile.weight_unit ?? 'lb')
  const [lengthUnit, setLengthUnit] = useState<LengthUnit>(user?.profile.length_unit ?? 'in')
  const [showMore, setShowMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const set = (key: keyof Fields) => (e: { target: { value: string } }) =>
    setFields((current) => ({ ...current, [key]: e.target.value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const data: BodyMeasurementInput = { notes: fields.notes.trim() || null }
    const weight = parseOptionalNumber(fields.body_weight)
    if (weight !== null) Object.assign(data, { body_weight: weight, weight_unit: weightUnit })
    const fat = parseOptionalNumber(fields.body_fat_pct)
    if (fat !== null) data.body_fat_pct = fat
    let hasLength = false
    for (const key of LENGTH_FIELDS) {
      const value = parseOptionalNumber(fields[key])
      if (value !== null) {
        data[key] = value
        hasLength = true
      }
    }
    if (hasLength) data.length_unit = lengthUnit
    if (weight === null && fat === null && !hasLength) {
      setError('Enter at least one measurement')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await bodyApi.create(data)
      setFields(EMPTY)
      onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the measurement')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="space-y-3">
        <h3 className="font-semibold">Log today</h3>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <TextField id="body_weight" label="Body weight" inputMode="decimal" value={fields.body_weight}
              onChange={set('body_weight')} placeholder="0.0" />
          </div>
          <UnitToggle label="Weight unit" value={weightUnit} options={['lb', 'kg']} onChange={setWeightUnit} />
        </div>
        {showMore ? (
          <>
            <TextField id="body_fat_pct" label="Body fat %" inputMode="decimal" value={fields.body_fat_pct}
              onChange={set('body_fat_pct')} />
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Circumference unit</span>
              <UnitToggle label="Length unit" value={lengthUnit} options={['in', 'cm']} onChange={setLengthUnit} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {LENGTH_FIELDS.map((key) => (
                <TextField key={key} id={key} label={key[0].toUpperCase() + key.slice(1)} inputMode="decimal"
                  value={fields[key]} onChange={set(key)} />
              ))}
            </div>
            <TextField id="notes" label="Notes" value={fields.notes} onChange={set('notes')} />
          </>
        ) : (
          <button type="button" className="text-sm text-accent" onClick={() => setShowMore(true)}>
            Add body fat and measurements
          </button>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </form>
    </Card>
  )
}

function describeEntry(m: BodyMeasurement): string {
  const parts: string[] = []
  if (m.body_weight !== null) parts.push(`${formatNumber(m.body_weight, 2)} ${m.weight_unit}`)
  if (m.body_fat_pct !== null) parts.push(`${formatNumber(m.body_fat_pct, 1)}% fat`)
  for (const key of LENGTH_FIELDS) {
    if (m[key] !== null) parts.push(`${key} ${formatNumber(m[key], 1)} ${m.length_unit}`)
  }
  for (const [key, value] of Object.entries(m.custom)) parts.push(`${key} ${formatNumber(value, 1)}`)
  return parts.join(' · ')
}

export default function BodyTab({ range }: { range: TimeRange }) {
  const loadChart = useCallback(() => analyticsApi.bodyWeight(range), [range])
  const chart = useLoad(`body-weight:${range}`, loadChart)
  const loadHistory = useCallback(() => bodyApi.list(), [])
  const history = useLoad('body-history', loadHistory)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const refresh = () => {
    chart.reload()
    history.reload()
  }

  async function remove(id: number) {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return
    setDeleteError(null)
    try {
      await bodyApi.remove(id)
      refresh()
    } catch {
      setDeleteError('Could not delete the entry')
    }
  }

  return (
    <div className="space-y-4">
      <MeasurementForm onSaved={refresh} />
      <Loadable loading={chart.loading} error={chart.error}>
        {() =>
          !chart.data || chart.data.points.length === 0 ? (
            <EmptyState icon={Scale} title="No weigh-ins in this period">
              Log your body weight a few times a week; the 7-day average smooths out daily swings.
            </EmptyState>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <StatCard label="Latest" value={`${formatNumber(chart.data.latest, 1)} ${chart.data.unit}`} />
                <StatCard
                  label="Change in period"
                  value={chart.data.change === null ? '—' : `${chart.data.change > 0 ? '+' : ''}${formatNumber(chart.data.change, 1)} ${chart.data.unit}`}
                />
              </div>
              <ChartCard title="Body weight" subtitle={`${chart.data.unit}, with the 7-day rolling average`}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart.data.points} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="measured_at" tickFormatter={formatShortDate} {...axisProps} minTickGap={16} />
                    <YAxis domain={['auto', 'auto']} {...axisProps} />
                    <Tooltip
                      {...tooltipProps}
                      labelFormatter={(label) => formatLongDate(String(label))}
                      formatter={(value, name) => [`${formatNumber(Number(value), 1)} ${chart.data?.unit}`, name]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} formatter={(value) => <span style={{ color: CHART.axis }}>{value}</span>} />
                    <Line dataKey="weight" name="Weigh-in" stroke={CHART.secondary} strokeWidth={0} isAnimationActive={false}
                      dot={{ r: 4, fill: CHART.secondary, stroke: CHART.surface, strokeWidth: 2 }} legendType="circle" />
                    <Line type="monotone" dataKey="rolling_avg_7d" name="7-day average" stroke={CHART.accent}
                      strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
            </>
          )
        }
      </Loadable>
      <Card className="p-4">
        <h3 className="font-semibold">History</h3>
        {deleteError && <ErrorText>{deleteError}</ErrorText>}
        <Loadable loading={history.loading} error={history.error}>
          {() =>
            !history.data || history.data.items.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Nothing logged yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {history.data.items.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{describeEntry(m)}</p>
                      <p className="text-xs text-muted">
                        {formatLongDate(m.measured_at)}
                        {m.notes && ` · ${m.notes}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete entry from ${formatLongDate(m.measured_at)}`}
                      onClick={() => remove(m.id)}
                      className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-red-300"
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loadable>
      </Card>
    </div>
  )
}
