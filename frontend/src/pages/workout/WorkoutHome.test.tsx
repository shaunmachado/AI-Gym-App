import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { workoutsApi } from '../../services/workouts'
import { AuthContext, type AuthState } from '../../stores/auth-context'
import type { User } from '../../types/api'
import { ACTIVE_WORKOUT_KEY } from './sync'
import { makeWorkout } from './testData'
import { WorkoutHome } from './WorkoutHome'

let nextUserId = 100

function renderHome() {
  // A fresh user id per test: the active-workout sync object is shared per user.
  const user = { id: nextUserId++, email: 'a@b.c', created_at: '', goals: [], profile: { weight_unit: 'lb' } } as unknown as User
  const auth: AuthState = { user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), reloadUser: vi.fn() }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <WorkoutHome />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  return user
}

afterEach(() => localStorage.clear())

describe('WorkoutHome', () => {
  it('offers templates and an empty workout when nothing is active, without a program', async () => {
    vi.spyOn(workoutsApi, 'active').mockRejectedValue(new ApiError(404, 'No active workout'))
    vi.spyOn(workoutsApi, 'nextWorkout').mockRejectedValue(new ApiError(404, 'Not Found'))
    vi.spyOn(workoutsApi, 'templates').mockResolvedValue([
      { id: 5, name: 'Pull A', program_id: null, program_name: null, program_version_id: null, day_of_week: null,
        position: 0, notes: null, exercises: [] },
    ])
    const start = vi.spyOn(workoutsApi, 'start').mockResolvedValue(makeWorkout({ name: 'Pull A', exercises: [] }))
    renderHome()

    expect(await screen.findByText('Pull A')).toBeInTheDocument()
    expect(screen.getByText(/Set up a program/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Pull A/ }))
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ template_id: 5, client_id: expect.any(String) }))
    expect(await screen.findByRole('timer', { name: 'Elapsed time' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish workout' })).toBeInTheDocument()
  })

  it('restores the active workout from the device after a refresh, even offline', async () => {
    const userId = nextUserId
    const saved = makeWorkout({ name: 'Saved push' })
    saved.exercises[0].sets[0] = { ...saved.exercises[0].sets[0], weight: '190', reps: 7, is_completed: true }
    localStorage.setItem(
      ACTIVE_WORKOUT_KEY,
      JSON.stringify({
        userId,
        workout: saved,
        queue: [{ kind: 'updateSet', id: 31, changes: { weight: 190, reps: 7, is_completed: true } }],
        idMap: {},
        nextTempId: -1,
      }),
    )
    const update = vi.spyOn(workoutsApi, 'updateSet').mockRejectedValue(new TypeError('Failed to fetch'))
    vi.spyOn(workoutsApi, 'active').mockRejectedValue(new TypeError('Failed to fetch'))
    renderHome()

    expect(screen.getByText('Saved push')).toBeInTheDocument()
    expect(screen.getByLabelText('Set 1 weight')).toHaveValue('190')
    expect(screen.getByRole('button', { name: 'Set 1 done, tap to undo' })).toBeInTheDocument()
    expect(await screen.findByText(/Offline · 1 unsaved/)).toBeInTheDocument()
    expect(update).toHaveBeenCalledWith(31, { weight: 190, reps: 7, is_completed: true })
  })
})
