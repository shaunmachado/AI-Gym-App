import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ExercisePicker } from './ExercisePicker'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('ExercisePicker quick create', () => {
  it('creates a missing exercise and selects it', async () => {
    const created = {
      id: 99, slug: 'spider-curl', name: 'Spider Curl', category: 'dumbbell', movement_pattern: 'elbow_flexion',
      mechanics: 'isolation', tracking_method: 'weight_reps', is_custom: true, is_archived: false,
      primary_muscles: ['biceps'], secondary_muscles: [], difficulty: 'beginner', equipment: [], instructions: null,
      muscles: [], alternatives: [],
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/muscle-groups')) return json([{ id: 1, slug: 'biceps', name: 'Biceps', region: 'upper' }])
      if (url.endsWith('/exercises') && init?.method === 'POST') return json(created, 201)
      return json({ items: [], total: 0, limit: 100, offset: 0 })
    })
    const onSelect = vi.fn()
    render(<ExercisePicker allowCreate onSelect={onSelect} onClose={() => {}} />)

    await userEvent.type(screen.getByLabelText('Search exercises'), 'Spider Curl')
    await userEvent.click(await screen.findByRole('button', { name: /Create "Spider Curl"/ }))
    expect(screen.getByLabelText('Name')).toHaveValue('Spider Curl')
    await userEvent.click(await screen.findByRole('button', { name: 'Biceps' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create and add' }))

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 99, name: 'Spider Curl' })))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      name: 'Spider Curl', category: 'dumbbell', primary_muscles: ['biceps'], movement_pattern: 'elbow_flexion',
    })
  })

  it('hides the create option unless allowed', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ items: [], total: 0, limit: 100, offset: 0 }))
    render(<ExercisePicker onSelect={() => {}} onClose={() => {}} />)
    expect(await screen.findByText(/No exercises match/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Create/ })).toBeNull()
  })
})
