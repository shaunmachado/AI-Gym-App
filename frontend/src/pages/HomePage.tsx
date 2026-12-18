import { Check, Target } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, ErrorText } from '../components/ui'
import { api, ApiError } from '../services/api'
import { useAuth } from '../stores/auth-context'
import type { FitnessGoal } from '../types/api'

const GOAL_LABELS: Record<FitnessGoal, string> = {
  hypertrophy: 'Muscle hypertrophy',
  strength: 'Strength',
  fat_loss: 'Fat loss',
  recomposition: 'Body recomposition',
  endurance: 'Muscular endurance',
  general_fitness: 'General fitness',
  athletic_performance: 'Athletic performance',
}

function greeting(now = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function GoalPicker({ initial, onSaved }: { initial: FitnessGoal[]; onSaved: () => Promise<void> }) {
  const [selected, setSelected] = useState<FitnessGoal[]>(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const toggle = (goal: FitnessGoal) =>
    setSelected((current) => (current.includes(goal) ? current.filter((g) => g !== goal) : [...current, goal]))

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await api.setGoals(selected)
      await onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your goals')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Pick one or more. The first one you pick is your primary goal.</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(GOAL_LABELS) as FitnessGoal[]).map((goal) => {
          const active = selected.includes(goal)
          return (
            <button
              key={goal}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(goal)}
              className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm transition ${
                active ? 'border-accent bg-accent/15 text-accent' : 'border-line text-neutral-300 hover:border-neutral-500'
              }`}
            >
              {active && <Check size={14} aria-hidden />}
              {GOAL_LABELS[goal]}
            </button>
          )
        })}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <Button onClick={save} disabled={busy || selected.length === 0}>
        {busy ? 'Saving…' : 'Save goals'}
      </Button>
    </div>
  )
}

export function HomePage() {
  const { user, reloadUser } = useAuth()
  const [editing, setEditing] = useState(false)
  if (!user) return null

  const name = user.profile.display_name ?? user.email.split('@')[0]
  const primaryFirst = [...user.goals].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  const showPicker = editing || user.goals.length === 0

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-muted">{greeting()},</p>
        <h1 className="text-2xl font-bold">{name}</h1>
      </div>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <Target size={18} className="text-accent" aria-hidden /> Your goals
          </h2>
          {!showPicker && (
            <button onClick={() => setEditing(true)} className="text-sm text-accent hover:underline">
              Edit
            </button>
          )}
        </div>
        {showPicker ? (
          <GoalPicker
            initial={primaryFirst.map((g) => g.goal)}
            onSaved={async () => {
              await reloadUser()
              setEditing(false)
            }}
          />
        ) : (
          <ul className="flex flex-wrap gap-2">
            {primaryFirst.map((g) => (
              <li key={g.id} className="rounded-full bg-surface-2 px-4 py-2 text-sm">
                {GOAL_LABELS[g.goal]}
                {g.is_primary && <span className="ml-2 text-xs text-accent">Primary</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Today</h2>
        <p className="text-sm text-muted">
          Your scheduled workout, training streak, recent personal records and AI insights will appear here once
          programs and workout tracking are built (Phases 3 to 7).
        </p>
      </Card>
    </div>
  )
}
