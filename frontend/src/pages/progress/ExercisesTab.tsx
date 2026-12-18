import { Dumbbell } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ExercisePicker } from '../../components/ExercisePicker'
import { axisProps, CHART, tooltipProps } from '../../components/progress/chartTheme'
import { ChartCard, EmptyState, Loadable, StatCard } from '../../components/progress/ProgressUi'
import { useLoad } from '../../components/progress/useLoad'
import { Card, SecondaryButton } from '../../components/ui'
import { analyticsApi, formatNumber, formatPct, formatShortDate } from '../../services/analytics'
import type { TimeRange } from '../../types/analytics'

function TrendLine({ data, dataKey, name, unit }: {
  data: object[]
  dataKey: string
  name: string
  unit: string
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={CHART.grid} />
        <XAxis dataKey="date" tickFormatter={formatShortDate} {...axisProps} minTickGap={16} />
        <YAxis domain={['auto', 'auto']} {...axisProps} />
        <Tooltip
          {...tooltipProps}
          labelFormatter={(label) => formatShortDate(String(label))}
          formatter={(value) => [`${formatNumber(Number(value), 1)} ${unit}`, name]}
        />
        <Line
          type="monotone"
          dataKey={dataKey}
          name={name}
          stroke={CHART.accent}
          strokeWidth={2}
          dot={{ r: 4, fill: CHART.accent, stroke: CHART.surface, strokeWidth: 2 }}
          activeDot={{ r: 6 }}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

function ExerciseStats({ exerciseId, range }: { exerciseId: number; range: TimeRange }) {
  const load = useCallback(
    () => Promise.all([analyticsApi.strength(exerciseId, range), analyticsApi.exercise(exerciseId, range)]),
    [exerciseId, range],
  )
  const { data, error, loading } = useLoad(`exercise:${exerciseId}:${range}`, load)

  return (
    <Loadable loading={loading} error={error}>
      {() => {
        if (!data) return null
        const [strength, stats] = data
        const unit = strength.unit
        if (strength.points.length === 0) {
          return (
            <EmptyState icon={Dumbbell} title={`No ${strength.exercise_name} sets in this period`}>
              Completed working sets from finished workouts appear here. Try a longer time range.
            </EmptyState>
          )
        }
        const hasEstimate = strength.points.some((p) => p.best_e1rm !== null)
        const hasWeight = strength.points.some((p) => p.max_weight !== null)
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatCard
                label="Best est. 1RM"
                value={stats.best_e1rm ? `${formatNumber(stats.best_e1rm.value, 1)} ${unit}` : '—'}
                hint={stats.best_e1rm ? `from ${formatNumber(stats.best_e1rm.weight, 2)} × ${stats.best_e1rm.reps}` : 'estimate'}
              />
              <StatCard
                label="Heaviest set"
                value={stats.max_weight ? `${formatNumber(stats.max_weight.weight, 2)} ${unit}` : '—'}
                hint={stats.max_weight ? `× ${stats.max_weight.reps} reps` : undefined}
              />
              <StatCard
                label="Improvement"
                value={formatPct(strength.summary.improvement_pct)}
                hint={strength.summary.improvement_basis === 'max_weight' ? 'by max weight' : 'by est. 1RM'}
              />
              <StatCard label="Sessions" value={stats.sessions} hint={`${formatNumber(stats.frequency_per_week, 1)} / week`} />
              <StatCard
                label="Avg working weight"
                value={stats.average_working_weight === null ? '—' : `${formatNumber(stats.average_working_weight, 1)} ${unit}`}
                hint={`${formatNumber(stats.average_reps_per_set, 1)} reps / set`}
              />
              <StatCard label="Total volume" value={formatNumber(stats.total_volume, 0)} hint={`${unit} × reps · ${strength.summary.pr_count} PRs`} />
            </div>
            {hasEstimate && (
              <ChartCard title="Estimated 1RM" subtitle={strength.e1rm_note}>
                <TrendLine data={strength.points} dataKey="best_e1rm" name="Est. 1RM" unit={unit} />
              </ChartCard>
            )}
            {hasWeight && (
              <ChartCard title="Heaviest set per session">
                <TrendLine data={strength.points} dataKey="max_weight" name="Max weight" unit={unit} />
              </ChartCard>
            )}
            {hasWeight && (
              <ChartCard title="Volume per session" subtitle={`${unit} × reps, working sets only`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={strength.points} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="date" tickFormatter={formatShortDate} {...axisProps} minTickGap={16} />
                    <YAxis tickFormatter={(v) => formatNumber(Number(v), 0)} {...axisProps} />
                    <Tooltip
                      {...tooltipProps}
                      labelFormatter={(label) => formatShortDate(String(label))}
                      formatter={(value) => [formatNumber(Number(value), 0), 'Volume']}
                    />
                    <Bar dataKey="volume" fill={CHART.accent} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
            {stats.max_reps_at_weight.length > 0 && (
              <Card className="p-4">
                <h3 className="font-semibold">Most reps at each weight</h3>
                <ul className="mt-2 divide-y divide-line text-sm">
                  {stats.max_reps_at_weight.map((row) => (
                    <li key={row.weight} className="flex justify-between py-2 tabular-nums">
                      <span>{formatNumber(row.weight, 2)} {unit}</span>
                      <span className="text-muted">
                        {row.reps} reps · {formatShortDate(row.date)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        )
      }}
    </Loadable>
  )
}

export default function ExercisesTab({ range }: { range: TimeRange }) {
  const [exercise, setExercise] = useState<{ id: number; name: string } | null>(null)
  const [picking, setPicking] = useState(false)

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs text-muted">Exercise</p>
          <p className="truncate font-semibold">{exercise?.name ?? 'None selected'}</p>
        </div>
        <SecondaryButton onClick={() => setPicking(true)}>{exercise ? 'Change' : 'Choose exercise'}</SecondaryButton>
      </Card>
      {exercise ? (
        <ExerciseStats exerciseId={exercise.id} range={range} />
      ) : (
        <EmptyState icon={Dumbbell} title="Pick an exercise">
          See its estimated 1RM, heaviest sets, volume and rep records over time.
        </EmptyState>
      )}
      {picking && (
        <ExercisePicker
          title="Choose exercise"
          onClose={() => setPicking(false)}
          onSelect={(picked) => {
            setExercise({ id: picked.id, name: picked.name })
            setPicking(false)
          }}
        />
      )}
    </div>
  )
}
