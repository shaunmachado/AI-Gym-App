import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { programsApi, templatesApi } from '../../services/programs'
import type { Program, ProgramSummary, Template } from '../../types/program'
import ProgramsPage from './ProgramsPage'

function summary(overrides: Partial<ProgramSummary> = {}): ProgramSummary {
  return {
    id: 1,
    name: 'Hypertrophy PPL',
    description: null,
    schedule_type: 'weekly',
    is_active: false,
    archived_at: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    current_version_number: 1,
    template_count: 1,
    ...overrides,
  }
}

const push: Template = {
  id: 10,
  name: 'Push A',
  program_id: 1,
  program_name: 'Hypertrophy PPL',
  program_version_id: 5,
  day_of_week: 1,
  position: 0,
  notes: null,
  exercises: [
    { id: 21, exercise_id: 1, exercise_name: 'Barbell Bench Press', position: 0, target_sets: 2, rep_min: 5, rep_max: 8, rest_seconds: 180, superset_group: null, notes: null },
    { id: 22, exercise_id: 2, exercise_name: 'Cable Fly', position: 1, target_sets: 2, rep_min: 10, rep_max: 15, rest_seconds: 90, superset_group: null, notes: null },
    { id: 23, exercise_id: 3, exercise_name: 'Lateral Raise', position: 2, target_sets: 3, rep_min: 12, rep_max: 20, rest_seconds: 90, superset_group: null, notes: null },
  ],
}

const program: Program = {
  ...summary({ is_active: true }),
  current_version: { id: 5, version_number: 1, change_summary: 'Created', created_at: '2026-12-01T10:00:00Z', templates: [push] },
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/programs/*" element={<ProgramsPage />} />
        <Route path="/exercises" element={<p>Exercise library page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Program list', () => {
  it('highlights the active program and activates another', async () => {
    const list = vi
      .spyOn(programsApi, 'list')
      .mockResolvedValue([summary({ id: 1, name: 'PPL', is_active: true }), summary({ id: 2, name: 'Upper Lower' })])
    const activate = vi.spyOn(programsApi, 'activate').mockResolvedValue(program)
    renderAt('/programs')

    const programs = await screen.findByRole('list', { name: 'Your programs' })
    const [first, second] = within(programs).getAllByRole('listitem')
    expect(within(first).getByText('Active')).toBeInTheDocument()
    expect(within(second).queryByText('Active')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Exercise library/ })).toHaveAttribute('href', '/exercises')

    await userEvent.click(screen.getByRole('button', { name: 'Activate Upper Lower' }))
    expect(activate).toHaveBeenCalledWith(2)
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  })

  it('creates a rotating program and opens it', async () => {
    vi.spyOn(programsApi, 'list').mockResolvedValue([])
    const create = vi.spyOn(programsApi, 'create').mockResolvedValue({ ...program, id: 9 })
    vi.spyOn(programsApi, 'get').mockResolvedValue({ ...program, id: 9 })
    vi.spyOn(programsApi, 'versions').mockResolvedValue([])
    renderAt('/programs')

    await userEvent.type(await screen.findByLabelText('Name'), 'Full Body')
    await userEvent.click(screen.getByRole('radio', { name: /Rotating/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Create program' }))
    expect(create).toHaveBeenCalledWith({ name: 'Full Body', schedule_type: 'rotating' })
    expect(await screen.findByText('Push A', { selector: 'span' })).toBeInTheDocument()
  })
})

describe('Program editor', () => {
  function setup() {
    vi.spyOn(programsApi, 'get').mockResolvedValue(program)
    vi.spyOn(programsApi, 'versions').mockResolvedValue([
      { id: 5, version_number: 1, change_summary: 'Created', created_at: '2026-12-01T10:00:00Z', template_count: 1, is_current: true, is_used: false },
    ])
    renderAt('/programs/1')
  }

  it('shows days and exercises and saves an edited target on blur', async () => {
    setup()
    const update = vi.spyOn(templatesApi, 'updateExercise').mockResolvedValue(push)
    const row = await screen.findByTestId('exercise-row-21')
    expect(within(row).getByText('Barbell Bench Press')).toBeInTheDocument()
    expect(screen.getByLabelText('Weekday for Push A')).toHaveValue('1')

    const sets = within(row).getByLabelText('Sets')
    await userEvent.clear(sets)
    await userEvent.type(sets, '3')
    sets.blur()
    await waitFor(() => expect(update).toHaveBeenCalledWith(10, 21, { target_sets: 3 }))
  })

  it('reorders with the move buttons and with drag and drop', async () => {
    setup()
    const reorder = vi.spyOn(templatesApi, 'reorderExercises').mockResolvedValue(push)
    await screen.findByTestId('exercise-row-21')

    await userEvent.click(screen.getByRole('button', { name: 'Move Barbell Bench Press down' }))
    await waitFor(() => expect(reorder).toHaveBeenCalledWith(10, [22, 21, 23]))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move Lateral Raise up' })).toBeEnabled())

    const rowFrom = screen.getByTestId('exercise-row-23')
    const rowTo = screen.getByTestId('exercise-row-21')
    fireEvent.pointerDown(within(rowFrom).getByRole('button', { name: 'Drag Lateral Raise' }))
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
    fireEvent.dragStart(rowFrom, { dataTransfer })
    fireEvent.dragOver(rowTo, { dataTransfer })
    fireEvent.drop(rowTo, { dataTransfer })
    await waitFor(() => expect(reorder).toHaveBeenLastCalledWith(10, [23, 21, 22]))
  })

  it('adds a day to the program', async () => {
    setup()
    const create = vi.spyOn(templatesApi, 'create').mockResolvedValue(push)
    await userEvent.type(await screen.findByLabelText('New day name'), 'Pull A')
    await userEvent.click(screen.getByRole('button', { name: 'Add day' }))
    expect(create).toHaveBeenCalledWith({ name: 'Pull A', program_id: 1 })
  })
})
