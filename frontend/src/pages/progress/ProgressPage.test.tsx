import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { analyticsApi } from '../../services/analytics'
import type { Dashboard } from '../../types/analytics'
import ProgressPage from './ProgressPage'

const emptyDashboard = (range: Dashboard['range']): Dashboard => ({
  range,
  unit: 'lb',
  workouts: 0,
  total_volume: 0,
  total_sets: 0,
  current_streak_weeks: 0,
  workouts_per_week: [],
  recent_records: [],
  body_weight: { unit: 'lb', latest: null, measured_at: null, rolling_avg_7d: null },
})

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/progress/*" element={<ProgressPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProgressPage', () => {
  it('shows empty states when there is no history and reloads on a new range', async () => {
    const dashboard = vi.spyOn(analyticsApi, 'dashboard').mockImplementation(async (range) => emptyDashboard(range))
    renderAt('/progress')
    expect(await screen.findByText('No workouts in this period')).toBeInTheDocument()
    expect(screen.getByText(/No weigh-ins yet/)).toBeInTheDocument()
    expect(screen.getByText('No new records in this period yet.')).toBeInTheDocument()
    expect(dashboard).toHaveBeenCalledWith('30d')

    await userEvent.click(screen.getByRole('button', { name: '90D' }))
    expect(dashboard).toHaveBeenLastCalledWith('90d')
    expect(screen.getByRole('button', { name: '90D' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows the records empty state', async () => {
    vi.spyOn(analyticsApi, 'personalRecords').mockResolvedValue([])
    renderAt('/progress/records')
    expect(await screen.findByText('No personal records yet')).toBeInTheDocument()
  })

  it('asks for an exercise before showing exercise charts', () => {
    renderAt('/progress/exercises')
    expect(screen.getByText('Pick an exercise')).toBeInTheDocument()
  })

  it('shows an error when loading fails', async () => {
    vi.spyOn(analyticsApi, 'muscleGroups').mockRejectedValue(new Error('offline'))
    renderAt('/progress/muscles')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load data')
  })
})
