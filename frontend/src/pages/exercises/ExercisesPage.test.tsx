import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { exercisesApi } from '../../services/exercises'
import { AuthContext, type AuthState } from '../../stores/auth-context'
import type { User } from '../../types/api'
import ExercisesPage from './ExercisesPage'
import { MUSCLES, detail, preference, summary } from './testData'

const user = { id: 1, email: 'lifter@example.com', created_at: '', goals: [], profile: { weight_unit: 'lb' } } as unknown as User

function renderAt(path: string) {
  const auth: AuthState = {
    user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), reloadUser: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/exercises/*" element={<ExercisesPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('Exercise library', () => {
  it('lists exercises, filters to my exercises and loads more', async () => {
    vi.spyOn(exercisesApi, 'muscleGroups').mockResolvedValue(MUSCLES)
    const list = vi.spyOn(exercisesApi, 'list').mockImplementation(async (filters = {}) => {
      if (filters.custom_only) return { items: [summary(9, 'Landmine Press', { is_custom: true })], total: 1, limit: 30, offset: 0 }
      if (filters.offset) return { items: [summary(3, 'Cable Fly')], total: 2, limit: 30, offset: 1 }
      return { items: [summary(1, 'Barbell Bench Press')], total: 2, limit: 30, offset: 0 }
    })
    renderAt('/exercises')

    expect(await screen.findByText('Barbell Bench Press')).toBeInTheDocument()
    expect(screen.getByText('2 exercises')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Load more/ }))
    expect(await screen.findByText('Cable Fly')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'My exercises' }))
    expect(await screen.findByText('Landmine Press')).toBeInTheDocument()
    expect(screen.queryByText('Barbell Bench Press')).not.toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ custom_only: true, offset: 0 }))
  })

  it('passes the muscle filter to the API', async () => {
    vi.spyOn(exercisesApi, 'muscleGroups').mockResolvedValue(MUSCLES)
    const list = vi.spyOn(exercisesApi, 'list').mockResolvedValue({ items: [], total: 0, limit: 30, offset: 0 })
    renderAt('/exercises')
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    await screen.findByRole('option', { name: 'Quads' })
    await userEvent.selectOptions(screen.getByLabelText('Muscle group'), 'quads')
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ muscle: 'quads' })))
    expect(await screen.findByText('No exercises match these filters.')).toBeInTheDocument()
  })
})

describe('Exercise detail', () => {
  it('shows muscles, alternatives and saves the preference', async () => {
    vi.spyOn(exercisesApi, 'get').mockResolvedValue(detail(1, 'Barbell Bench Press'))
    vi.spyOn(exercisesApi, 'getPreference').mockResolvedValue(preference(1))
    const save = vi.spyOn(exercisesApi, 'setPreference').mockImplementation(async (_id, body) => ({
      ...preference(1), ...body, updated_at: '2026-12-17T10:00:00Z',
    }))
    renderAt('/exercises/1')

    expect(await screen.findByRole('heading', { name: 'Barbell Bench Press' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Dumbbell Bench Press/ })).toHaveAttribute('href', '/exercises/2')
    expect(screen.getByText('Weight and reps')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Archive/ })).not.toBeInTheDocument() // library exercise

    await userEvent.click(screen.getByRole('button', { name: 'Prefer' }))
    await userEvent.type(screen.getByLabelText('Min reps'), '10')
    await userEvent.type(screen.getByLabelText('Max reps'), '8')
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Minimum reps must not be more than maximum reps')
    expect(save).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText('Max reps'))
    await userEvent.type(screen.getByLabelText('Max reps'), '12')
    await userEvent.type(screen.getByLabelText('Weight increment'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await screen.findByRole('button', { name: 'Saved' })
    expect(save).toHaveBeenCalledWith(1, expect.objectContaining({
      status: 'preferred', rep_min: 10, rep_max: 12, weight_increment: '5', weight_unit: 'lb',
    }))
  })

  it('archives a custom exercise', async () => {
    const custom = detail(9, 'Landmine Press', { is_custom: true, alternatives: [] })
    vi.spyOn(exercisesApi, 'get').mockResolvedValue(custom)
    vi.spyOn(exercisesApi, 'getPreference').mockResolvedValue(preference(9))
    const archive = vi.spyOn(exercisesApi, 'setArchived').mockResolvedValue({ ...custom, is_archived: true })
    renderAt('/exercises/9')

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
    expect(archive).toHaveBeenCalledWith(9, true)
    expect(await screen.findByRole('button', { name: 'Unarchive' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/exercises/9/edit')
  })

  it('shows not found for a missing exercise', async () => {
    const { ApiError } = await import('../../services/api')
    vi.spyOn(exercisesApi, 'get').mockRejectedValue(new ApiError(404, 'Exercise not found'))
    vi.spyOn(exercisesApi, 'getPreference').mockRejectedValue(new ApiError(404, 'Exercise not found'))
    renderAt('/exercises/404')
    expect(await screen.findByRole('alert')).toHaveTextContent('Exercise not found')
  })
})

describe('Custom exercise form', () => {
  it('requires a primary muscle, then creates the exercise', async () => {
    vi.spyOn(exercisesApi, 'muscleGroups').mockResolvedValue(MUSCLES)
    const create = vi.spyOn(exercisesApi, 'create').mockResolvedValue(detail(9, 'Landmine Press', { is_custom: true }))
    vi.spyOn(exercisesApi, 'get').mockResolvedValue(detail(9, 'Landmine Press', { is_custom: true }))
    vi.spyOn(exercisesApi, 'getPreference').mockResolvedValue(preference(9))
    renderAt('/exercises/new')

    await userEvent.type(screen.getByLabelText('Name'), '  Landmine Press ')
    await userEvent.selectOptions(screen.getByLabelText('Movement pattern'), 'vertical_push')
    await userEvent.type(screen.getByLabelText('Equipment (comma separated)'), 'Barbell, landmine,')
    await userEvent.click(screen.getByRole('button', { name: 'Create exercise' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick at least one primary muscle')

    const chest = await screen.findByRole('button', { name: 'Chest: not used' })
    await userEvent.click(chest)
    await userEvent.click(screen.getByRole('button', { name: 'Triceps: not used' }))
    await userEvent.click(screen.getByRole('button', { name: 'Triceps: primary' }))
    expect(screen.getByRole('button', { name: 'Triceps: secondary' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Create exercise' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toMatchObject({
      name: 'Landmine Press',
      movement_pattern: 'vertical_push',
      equipment: ['barbell', 'landmine'],
      primary_muscles: ['chest'],
      secondary_muscles: ['triceps'],
      alternative_ids: [],
      instructions: null,
    })
    expect(await screen.findByRole('heading', { name: 'Landmine Press' })).toBeInTheDocument()
  })

  it('shows the API error, e.g. a duplicate name', async () => {
    const { ApiError } = await import('../../services/api')
    vi.spyOn(exercisesApi, 'muscleGroups').mockResolvedValue(MUSCLES)
    vi.spyOn(exercisesApi, 'create').mockRejectedValue(new ApiError(409, "An exercise named 'X' already exists"))
    renderAt('/exercises/new')
    await userEvent.type(screen.getByLabelText('Name'), 'X')
    await userEvent.click(await screen.findByRole('button', { name: 'Chest: not used' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create exercise' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
  })

  it('refuses to edit a library exercise', async () => {
    vi.spyOn(exercisesApi, 'get').mockResolvedValue(detail(1, 'Barbell Bench Press'))
    renderAt('/exercises/1/edit')
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be edited')
    expect(within(document.body).queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })
})
