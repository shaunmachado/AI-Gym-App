import { AlertTriangle, CheckCircle2, CircleHelp, PersonStanding } from 'lucide-react'
import { useCallback } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisProps, CHART, tooltipProps } from '../../components/progress/chartTheme'
import { EmptyState, Loadable } from '../../components/progress/ProgressUi'
import { useLoad } from '../../components/progress/useLoad'
import { Card } from '../../components/ui'
import { analyticsApi, formatNumber } from '../../services/analytics'
import type { BalanceCheck, MuscleGroups, TimeRange } from '../../types/analytics'
import { muscleChartRows } from './progressData'

const STATUS = {
  balanced: { icon: CheckCircle2, className: 'text-accent', label: 'Balanced' },
  imbalanced: { icon: AlertTriangle, className: 'text-amber-400', label: 'Imbalance' },
  insufficient_data: { icon: CircleHelp, className: 'text-muted', label: 'Not enough data' },
} as const

function BalanceNote({ check }: { check: BalanceCheck }) {
  const status = STATUS[check.status]
  const Icon = status.icon
  return (
    <li className="flex gap-3 py-3">
      <Icon size={18} className={`mt-0.5 shrink-0 ${status.className}`} aria-hidden />
      <div>
        <p className="text-sm font-medium">
          {check.label} <span className={`text-xs ${status.className}`}>· {status.label}</span>
        </p>
        <p className="text-xs text-muted">{check.explanation}</p>
      </div>
    </li>
  )
}

function MuscleChart({ data }: { data: MuscleGroups }) {
  const rows = muscleChartRows(data)
  return (
    <Card className="p-4">
      <h3 className="font-semibold">Weekly sets per muscle group</h3>
      <p className="text-xs text-muted">Average per week. Indirect sets count as half a set.</p>
      <div className="mt-3" style={{ height: Math.max(160, rows.length * 30 + 48) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barSize={14}>
            <CartesianGrid horizontal={false} stroke={CHART.grid} />
            <XAxis type="number" {...axisProps} />
            <YAxis type="category" dataKey="name" width={92} {...axisProps} />
            <Tooltip
              {...tooltipProps}
              formatter={(value, name) => [formatNumber(Number(value), 1), name]}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={(value) => <span style={{ color: CHART.axis }}>{value}</span>} />
            <Bar dataKey="direct" name="Direct" stackId="sets" fill={CHART.primary} stroke={CHART.surface} strokeWidth={2} />
            <Bar
              dataKey="indirect"
              name="Indirect (×0.5)"
              stackId="sets"
              fill={CHART.secondary}
              stroke={CHART.surface}
              strokeWidth={2}
              radius={[0, 4, 4, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

export default function MusclesTab({ range }: { range: TimeRange }) {
  const load = useCallback(() => analyticsApi.muscleGroups(range), [range])
  const { data, error, loading } = useLoad(`muscles:${range}`, load)

  return (
    <Loadable loading={loading} error={error}>
      {() => {
        if (!data) return null
        if (data.muscles.length === 0) {
          return (
            <EmptyState icon={PersonStanding} title="No muscle data in this period">
              Weekly sets per muscle group appear once you finish workouts.
            </EmptyState>
          )
        }
        return (
          <div className="space-y-4">
            <MuscleChart data={data} />
            <Card className="p-4">
              <h3 className="font-semibold">Balance</h3>
              <ul className="divide-y divide-line">
                {data.balance.map((check) => (
                  <BalanceNote key={check.key} check={check} />
                ))}
              </ul>
            </Card>
            <Card className="p-4">
              <h3 className="font-semibold">Details</h3>
              <table className="mt-2 w-full text-sm tabular-nums">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="py-1 font-normal">Muscle</th>
                    <th className="py-1 text-right font-normal">Direct</th>
                    <th className="py-1 text-right font-normal">Indirect</th>
                    <th className="py-1 text-right font-normal">Share</th>
                    <th className="py-1 text-right font-normal">Last</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.muscles.map((m) => (
                    <tr key={m.slug}>
                      <td className="py-2">{m.name}</td>
                      <td className="py-2 text-right">{m.direct_sets}</td>
                      <td className="py-2 text-right">{m.indirect_sets}</td>
                      <td className="py-2 text-right">{formatNumber(m.distribution_pct, 0)}%</td>
                      <td className="py-2 text-right text-muted">
                        {m.days_since_trained === null ? '—' : m.days_since_trained === 0 ? 'today' : `${m.days_since_trained}d`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted">{data.rule}</p>
            </Card>
          </div>
        )
      }}
    </Loadable>
  )
}
