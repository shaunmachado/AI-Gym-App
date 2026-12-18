import { describe, expect, it } from 'vitest'
import { convertWeight, formatWeight } from './units'

describe('units', () => {
  it('converts between lb and kg', () => {
    expect(convertWeight(185, 'lb', 'kg')).toBeCloseTo(83.9146, 3)
    expect(convertWeight(100, 'kg', 'lb')).toBeCloseTo(220.462, 2)
    expect(convertWeight(50, 'kg', 'kg')).toBe(50)
  })

  it('formats weights', () => {
    expect(formatWeight('185.00', 'lb')).toBe('185 lb')
    expect(formatWeight(82.555)).toBe('82.56')
    expect(formatWeight(null)).toBe('—')
  })
})
