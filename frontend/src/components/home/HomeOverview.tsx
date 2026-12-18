import { CalendarDays, ChevronRight, Flame, Scale, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Card } from '../ui'
import { analyticsApi, describeRecord, formatNumber, formatShortDate } from '../../services/analytics'
import { workoutsApi } from '../../services/workouts'
import type { Dashboard } from '../../types/analytics'
import type { NextWorkout, WorkoutSummary } from '../../types/workout'

const REASON_TEXT: Record<NextWorkout['reason'], string> = {
  scheduled_today: 'Scheduled for today',
  next_in_rotation: 'Next in your rotation',
  rest_day: 'Rest day. Recover well, or train anyway from the Workout tab.',
  no_active_program: 'No active program yet. Build one in Programs.',
}

/** Home dashboard: today's workout, weekly progress, recent records, body weight and recent workouts. */
export function HomeOverview() {
  const [next, setNext] = useState<NextWorkout | null>(null)
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [recent, setRecent] = useState<WorkoutSummary[]>([])

  useEffect(() => {
    workoutsApi.nextWorkout().then(setNext, () => setNext(null))
    analyticsApi.dashboard('30d').then(setDashboard, () => setDashboard(null))
    workoutsApi.list({ status: 'completed', limit: 3 }).then((page) => setRecent(page.items), () => setRecent([]))
  }, [])

  const thisWeek = dashboard?.workouts_per_week.at(-1)?.workouts ?? 0

  return (
    <>
      <Card>
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <CalendarDays size={18} className="text-accent" aria-hidden /> Today
        </h2>
        {next?.template ? (
          <>
            <p className="text-sm text-muted">{REASON_TEXT[next.reason]}</p>
            <p className="mt-2 text-lg font-semibold">{next.template.name}</p>
            <p className="text-sm text-muted">
              {next.template.exercises.map((e) => e.exercise_name).join(' · ') || 'No exercises yet'}
            </p>
            <Link
              to="/workout"
              className="mt-4 flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-black hover:bg-accent-strong"
            >
              Start workout
            </Link>
          </>
        ) : (
          <p className="text-sm text-muted">
            {next ? REASON_TEXT[next.reason] : 'Start a workout from the Workout tab.'}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="This week" value={`${thisWeek}`} hint="workouts" />
        <Stat
          label="Streak"
          value={`${dashboard?.current_streak_weeks ?? 0}`}
          hint="weeks"
          icon={<Flame size={14} className="text-accent" aria-hidden />}
        />
        <Stat label="30 days" value={`${dashboard?.workouts ?? 0}`} hint="workouts" />
      </div>

      {dashboard && dashboard.recent_records.length > 0 && (
        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <Trophy size={18} className="text-accent" aria-hidden /> Recent personal records
          </h2>
          <ul className="space-y-2 text-sm">
            {dashboard.recent_records.slice(0, 4).map((record) => (
              <li key={record.id} className="flex justify-between gap-3">
                <span>{record.exercise_name}</span>
                <span className="text-muted">{describeRecord(record)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {dashboard?.body_weight.latest != null && (
        <Card>
          <h2 className="mb-1 flex items-center gap-2 font-semibold">
            <Scale size={18} className="text-accent" aria-hidden /> Body weight
          </h2>
          <p className="text-2xl font-bold">
            {formatNumber(dashboard.body_weight.latest, 1)} {dashboard.body_weight.unit}
          </p>
          {dashboard.body_weight.rolling_avg_7d != null && (
            <p className="text-sm text-muted">
              7-day average {formatNumber(dashboard.body_weight.rolling_avg_7d, 1)} {dashboard.body_weight.unit}
            </p>
          )}
        </Card>
      )}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Recent workouts</h2>
          <Link to="/workout/history" className="text-sm text-accent hover:underline">
            All
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="text-sm text-muted">Your completed workouts will show up here.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recent.map((workout) => (
              <li key={workout.id}>
                <Link to={`/workout/history/${workout.id}`} className="flex items-center gap-3 py-3">
                  <span className="flex-1">
                    <span className="block font-medium">{workout.name}</span>
                    <span className="text-xs text-muted">
                      {formatShortDate(workout.started_at)} · {workout.completed_sets} sets ·{' '}
                      {formatNumber(Number(workout.volume), 0)} {workout.volume_unit}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function Stat({ label, value, hint, icon }: { label: string; value: string; hint: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface-1 p-3">
      <p className="flex items-center gap-1 text-xs text-muted">
        {icon}
        {label}
      </p>
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-xs text-muted">{hint}</p>
    </div>
  )
}
