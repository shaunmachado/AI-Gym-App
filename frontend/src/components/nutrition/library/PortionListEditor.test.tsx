import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { nutritionApi } from '../../../services/nutrition'
import { makeFood, makeNutrients } from '../../../test/nutritionFixtures'
import { PortionListEditor } from './PortionListEditor'
import { MAX_PORTIONS, type PortionDraft, draftFromFood } from './portions'

const granola = makeFood()
const milk = makeFood({
  id: 8,
  name: 'Milk',
  brand: null,
  basis: 'ml',
  serving_size: null,
  serving_label: null,
  per_100: makeNutrients({ energy_kcal: 46, protein_g: 3.5, carbs_g: 4.8, fat_g: 1.8 }),
})

function renderEditor(start: PortionDraft[], error?: string) {
  const changes = vi.fn()
  function Harness() {
    const [drafts, setDrafts] = useState(start)
    return (
      <PortionListEditor
        kind="recipe"
        drafts={drafts}
        onChange={(next) => {
          changes(next)
          setDrafts(next)
        }}
        error={error}
      />
    )
  }
  render(<Harness />)
  return changes
}

describe('Portion list editor', () => {
  it('says that the list is empty and shows the error it is given', () => {
    renderEditor([], 'Add at least one ingredient.')
    expect(screen.getByText('No ingredients yet. Add the foods that go into the dish.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one ingredient.')
  })

  it('adds the same food twice as two rows and removes only the row that was asked for', async () => {
    vi.spyOn(nutritionApi, 'searchFoods').mockResolvedValue([granola, milk])
    const changes = renderEditor([draftFromFood(granola, 100, 'g'), draftFromFood(milk, 200, 'ml')])

    await userEvent.click(screen.getByRole('button', { name: 'Add ingredient' }))
    const dialog = screen.getByRole('dialog', { name: 'Add ingredient' })
    await userEvent.click(await within(dialog).findByText('Granola'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to recipe' }))

    const rows = () => within(screen.getByRole('region', { name: 'Ingredients' })).getAllByRole('listitem')
    expect(rows()).toHaveLength(3)
    expect(within(rows()[2]).getByText('1 serving (45 g) · 203 kcal · Crunchy Co')).toBeInTheDocument()

    // Two rows are named Granola, so their buttons say which row they are; the milk has its name to itself.
    expect(within(rows()[0]).getByRole('button', { name: 'Change the portion of Granola, row 1' })).toBeInTheDocument()
    expect(within(rows()[1]).getByRole('button', { name: 'Remove Milk' })).toBeInTheDocument()
    expect(within(rows()[2]).getByRole('button', { name: 'Change the portion of Granola, row 3' })).toBeInTheDocument()
    expect(within(rows()[2]).getByRole('button', { name: 'Remove Granola, row 3' })).toBeInTheDocument()
    // The first one goes, the one just added stays.
    await userEvent.click(within(rows()[0]).getByRole('button', { name: 'Remove Granola, row 1' }))
    expect(rows()).toHaveLength(2)
    expect(within(rows()[0]).getByText('Milk')).toBeInTheDocument()
    expect(within(rows()[1]).getByText('1 serving (45 g) · 203 kcal · Crunchy Co')).toBeInTheDocument()
    // Only one Granola is left: it goes by its name alone again.
    expect(within(rows()[1]).getByRole('button', { name: 'Remove Granola' })).toBeInTheDocument()
    expect(changes).toHaveBeenCalledTimes(2)
  })

  it('opens the portion from the row itself as well as from its pencil, and closing changes nothing', async () => {
    const changes = renderEditor([draftFromFood(granola, 100, 'g')])

    await userEvent.click(screen.getByText('Granola'))
    const dialog = screen.getByRole('dialog', { name: 'Portion of Granola' })
    await userEvent.click(within(dialog).getByRole('button', { name: '200 g' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('100 g · 450 kcal · Crunchy Co')).toBeInTheDocument()
    expect(changes).not.toHaveBeenCalled()
  })

  it('stops offering to add once the list is as long as the API takes', () => {
    renderEditor(Array.from({ length: MAX_PORTIONS }, () => draftFromFood(granola, 10, 'g')))
    expect(screen.getAllByRole('listitem')).toHaveLength(50)
    expect(screen.queryByRole('button', { name: 'Add ingredient' })).not.toBeInTheDocument()
    expect(screen.getByText('A recipe can have up to 50 ingredients.')).toBeInTheDocument()
  })
})
