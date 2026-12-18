import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { WorkoutSync } from '../../pages/workout/sync'
import { fakeApi, makeExercise, makeSet, makeWorkout, memoryStorage } from '../../pages/workout/testData'
import type { WorkoutExercise } from '../../types/workout'
import { WorkoutEditor } from './WorkoutEditor'
import { useSyncSnapshot } from './hooks'

function Harness({ sync, onSetCompleted }: { sync: WorkoutSync; onSetCompleted?: (s: number) => void }) {
  const { workout } = useSyncSnapshot(sync)
  return workout ? <WorkoutEditor workout={workout} sync={sync} unit="lb" onSetCompleted={onSetCompleted} /> : null
}

function renderCard(exercise: WorkoutExercise = makeExercise(3)) {
  const api = fakeApi()
  const sync = new WorkoutSync(api, { userId: 1, storage: memoryStorage() })
  sync.setWorkout(makeWorkout({ exercises: [exercise] }))
  const onSetCompleted = vi.fn()
  render(
    <MemoryRouter>
      <Harness sync={sync} onSetCompleted={onSetCompleted} />
    </MemoryRouter>,
  )
  return { api, sync, onSetCompleted, user: userEvent.setup() }
}

describe('set logging', () => {
  it('shows the previous performance next to each set', () => {
    renderCard()
    const previous = screen.getAllByTestId('previous').map((el) => el.textContent)
    expect(previous).toEqual(['185 × 8', '185 × 7'])
    expect(screen.getByText(/Previous workout · Dec 14/)).toBeInTheDocument()
  })

  it('logs typed weight and reps, then completes the set and starts the rest timer', async () => {
    const { api, sync, onSetCompleted, user } = renderCard()
    await user.type(screen.getByLabelText('Set 1 weight'), '190')
    await user.type(screen.getByLabelText('Set 1 reps'), '7')
    await user.click(screen.getByRole('button', { name: 'Complete set 1' }))

    expect(screen.getByRole('button', { name: 'Set 1 done, tap to undo' })).toHaveAttribute('aria-pressed', 'true')
    expect(sync.workout!.exercises[0].sets[0]).toMatchObject({ weight: '190', reps: 7, is_completed: true })
    expect(onSetCompleted).toHaveBeenCalledWith(180)
    await sync.flush()
    const calls = api.updateSet.mock.calls.filter(([id]) => id === 31).map(([, changes]) => changes)
    expect(Object.assign({}, ...calls)).toEqual({ weight: 190, weight_unit: 'lb', reps: 7, is_completed: true })
  })

  it('completes an empty set in one tap using the previous workout', async () => {
    const { sync, user } = renderCard()
    expect(screen.getByLabelText('Set 2 weight')).toHaveAttribute('placeholder', '185')
    expect(screen.getByLabelText('Set 2 reps')).toHaveAttribute('placeholder', '7')
    await user.click(screen.getByRole('button', { name: 'Complete set 2' }))
    expect(sync.workout!.exercises[0].sets[1]).toMatchObject({ weight: '185', reps: 7, is_completed: true })
  })

  it('uses the weight just lifted for the next set', async () => {
    const { sync, user } = renderCard()
    await user.type(screen.getByLabelText('Set 1 weight'), '195')
    await user.click(screen.getByRole('button', { name: 'Complete set 1' }))
    await user.click(screen.getByRole('button', { name: 'Complete set 2' }))
    expect(sync.workout!.exercises[0].sets[1]).toMatchObject({ weight: '195', reps: 7 })
  })

  it('undoes a completed set', async () => {
    const { sync, user } = renderCard()
    await user.click(screen.getByRole('button', { name: 'Complete set 1' }))
    await user.click(screen.getByRole('button', { name: 'Set 1 done, tap to undo' }))
    expect(sync.workout!.exercises[0].sets[0].is_completed).toBe(false)
    expect(sync.workout!.exercises[0].sets[0].completed_at).toBeNull()
  })

  it('adds a set that copies the last one', async () => {
    const exercise = makeExercise(3, { sets: [makeSet(31, 0, { weight: '100.00', reps: 5 })] })
    const { api, user } = renderCard(exercise)
    await user.click(screen.getByRole('button', { name: 'Add set' }))
    expect(screen.getByLabelText('Set 2 weight')).toHaveValue('100')
    expect(screen.getByLabelText('Set 2 reps')).toHaveValue('5')
    expect(api.addSet).toHaveBeenCalledWith(3, expect.objectContaining({ weight: 100, reps: 5 }))
  })

  it('changes the set type and deletes a set from the set options', async () => {
    const { sync, user } = renderCard()
    await user.click(screen.getByRole('button', { name: 'Set 1 options' }))
    const sheet = screen.getByRole('dialog', { name: 'Set 1' })
    await user.click(within(sheet).getByRole('button', { name: 'Warm-up' }))
    expect(sync.workout!.exercises[0].sets[0].set_type).toBe('warmup')
    // Warm-ups are labelled W and the next set becomes set 1.
    expect(screen.getByRole('button', { name: 'Set W options' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete set' }))
    expect(sync.workout!.exercises[0].sets).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Set 1 options' })).toBeInTheDocument()
  })

  it('ignores invalid numbers', async () => {
    const { sync, user } = renderCard()
    await user.type(screen.getByLabelText('Set 1 reps'), 'abc')
    await user.tab()
    expect(sync.workout!.exercises[0].sets[0].reps).toBeNull()
  })
})
