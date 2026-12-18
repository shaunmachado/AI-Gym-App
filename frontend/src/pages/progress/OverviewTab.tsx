import { Activity } from 'lucide-react'
import { useCallback } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisProps, CHART, tooltipProps } from '../../components/progress/chartTheme'
import { ChartCard, EmptyState, Loadable, StatCard } from '../../components/progress/ProgressUi'
import { useLoad } from '../../components/progress/useLoad'
import { Card } from '../../components/ui'
import { analyticsApi, formatNumber, formatShortDate } from '../../services/analytics'
import type { TimeRange } from '../../types/analytics'
import { RecordList } from './RecordList'

export default function OverviewTab({ range }: { range: TimeRange }) {
  const load = useCallback(() => analyticsApi.dashboard(range), [range])
  const { data, error, loading } = useLoad(`dashboard:${range}`, load)

  return (
    <Loadable loading={loading} error={error}>
      {() => {
        if (!data) return null
        const bw = data.body_weight
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Workouts" value={data.workouts} />
              <StatCard label="Streak" value={`${data.current_streak_weeks} wk`} hint="weeks in a row" />
              <StatCard label="Working sets" value={formatNumber(data.total_sets, 0)} />
              <StatCard label="Volume" value={formatNumber(data.total_volume, 0)} hint={`${data.unit} × reps`} />
            </div>
            {data.workouts === 0 ? (
              <EmptyState icon={Activity} title="No workouts in this period">
                Finish a workout and your progress shows up here. Try a longer time range if you have older history.
              </EmptyState>
            ) : (
              <ChartCard title="Workouts per week">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.workouts_per_week} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="week_start" tickFormatter={formatShortDate} {...axisProps} minTickGap={16} />
                    <YAxis allowDecimals={false} {...axisProps} />
                    <Tooltip
                      {...tooltipProps}
                      labelFormatter={(label) => `Week of ${formatShortDate(String(label))}`}
                      formatter={(value) => [value, 'Workouts']}
                    />
                    <Bar dataKey="workouts" fill={CHART.accent} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
            <Card className="p-4">
              <h3 className="font-semibold">Body weight</h3>
              {bw.latest === null ? (
                <p className="mt-1 text-sm text-muted">No weigh-ins yet. Log one in the Body tab.</p>
              ) : (
                <p className="mt-1 text-sm text-muted">
                  <span className="text-xl font-bold text-neutral-100 tabular-nums">
                    {formatNumber(bw.latest, 1)} {bw.unit}
                  </span>{' '}
                  · 7-day average {formatNumber(bw.rolling_avg_7d, 1)} {bw.unit}
                </p>
              )}
            </Card>
            <Card className="p-4">
              <h3 className="font-semibold">Recent personal records</h3>
              {data.recent_records.length === 0 ? (
                <p className="mt-1 text-sm text-muted">No new records in this period yet.</p>
              ) : (
                <RecordList records={data.recent_records} />
              )}
            </Card>
          </div>
        )
      }}
    </Loadable>
  )
}
