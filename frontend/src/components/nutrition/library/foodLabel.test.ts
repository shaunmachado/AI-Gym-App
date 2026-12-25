import { describe, expect, it } from 'vitest'
import { makeFood } from '../../../test/nutritionFixtures'
import { foodRows } from './foodLabel'

const yogurt = (id: number, brand: string | null = null, name = 'Greek yogurt') => makeFood({ id, name, brand })

describe('foodRows', () => {
  it('leaves a food whose name and brand are its own in the list with its plain name', () => {
    const rows = foodRows([yogurt(1, 'Alpha'), yogurt(2, 'Beta'), yogurt(3), makeFood({ id: 4, name: 'Milk', brand: null })])
    expect(rows.map((row) => row.label)).toEqual(['Greek yogurt, Alpha', 'Greek yogurt, Beta', 'Greek yogurt', 'Milk'])
    expect(rows.every((row) => row.same === undefined)).toBe(true)
    expect(rows.map((row) => row.food.id)).toEqual([1, 2, 3, 4])
    expect(foodRows([])).toEqual([])
  })

  it('adds the row to the name of foods that share their name and their brand, and says where each is among them', () => {
    // Rows 1, 3 and 6 have no brand, rows 2 and 5 are both by Alpha, row 4 has a brand of its own.
    const rows = foodRows([yogurt(1), yogurt(2, 'Alpha'), yogurt(3), yogurt(4, 'Beta'), yogurt(5, 'Alpha'), yogurt(6)])
    expect(rows.map((row) => row.label)).toEqual([
      'Greek yogurt, row 1',
      'Greek yogurt, Alpha, row 2',
      'Greek yogurt, row 3',
      'Greek yogurt, Beta',
      'Greek yogurt, Alpha, row 5',
      'Greek yogurt, row 6',
    ])
    expect(rows.map((row) => row.same)).toEqual([
      { row: 1, place: 1, count: 3 },
      { row: 2, place: 1, count: 2 },
      { row: 3, place: 2, count: 3 },
      undefined,
      { row: 5, place: 2, count: 2 },
      { row: 6, place: 3, count: 3 },
    ])
    // Every row has a name of its own.
    expect(new Set(rows.map((row) => row.label)).size).toBe(rows.length)
  })

  it('goes by what a screen reader would say: capitals, extra spaces and where the comma comes from make no difference', () => {
    const rows = foodRows([
      yogurt(1, 'Alpha'),
      yogurt(2, 'ALPHA', 'greek  yogurt'),
      // The brand typed into the name gives the same "Greek yogurt, Alpha".
      yogurt(3, null, 'Greek yogurt, Alpha'),
    ])
    expect(rows.map((row) => row.label)).toEqual([
      'Greek yogurt, Alpha, row 1',
      'greek  yogurt, ALPHA, row 2',
      'Greek yogurt, Alpha, row 3',
    ])
    expect(rows[2].same).toEqual({ row: 3, place: 3, count: 3 })
  })
})
