import { describe, expect, it } from 'vitest'
import { savingsTargetProjection } from '../../functions/shared/learn/projections.js'

describe('pay yourself first savings target', () => {
  it('projects a fixed share of net income without inventing affordability', () => {
    const result = savingsTargetProjection({ income: 2500, targetRate: 15, years: 20 })

    expect(result.monthlySavings).toBe(375)
    expect(result.annualSavings).toBe(4500)
    expect(result.accumulated).toBe(90000)
    expect(result.series).toHaveLength(21)
    expect(result.series.at(-1)).toBe(90000)
  })
})
