import { describe, expect, it } from 'vitest'
import {
  distributionShares,
  flowPeriodAmount,
  normalizeFlowPeriod,
  positiveCompositionShares,
} from '../../src/utils/flow-period.js'

describe('flow period amounts', () => {
  it('keeps annual amounts and divides monthly averages by 12', () => {
    expect(flowPeriodAmount(68148, 'annual')).toBe(68148)
    expect(flowPeriodAmount(68148, 'monthly')).toBe(5679)
    expect(flowPeriodAmount(-1200, 'monthly')).toBe(-100)
  })

  it('treats unknown periods as annual and invalid amounts as zero', () => {
    expect(normalizeFlowPeriod('weekly')).toBe('annual')
    expect(flowPeriodAmount(1200, undefined)).toBe(1200)
    expect(flowPeriodAmount(undefined, 'monthly')).toBe(0)
    expect(flowPeriodAmount(Number.NaN, 'annual')).toBe(0)
  })

  it('keeps percentages invariant when numerator and denominator scale together', () => {
    const entries = [
      { id: 'a', value: 54000 },
      { id: 'b', value: 14148 },
    ]
    const annual = distributionShares(entries, 68148)
    const monthly = distributionShares(
      entries.map((entry) => ({ ...entry, value: flowPeriodAmount(entry.value, 'monthly') })),
      flowPeriodAmount(68148, 'monthly'),
    )
    expect(monthly.map(({ percentage }) => percentage)).toEqual(
      annual.map(({ percentage }) => percentage),
    )
  })
})

describe('distribution shares', () => {
  it('uses the total as denominator instead of normalising to the largest entry', () => {
    const shares = distributionShares(
      [
        { id: 'a', value: 25 },
        { id: 'b', value: 25 },
      ],
      100,
    )
    expect(shares.map(({ percentage }) => percentage)).toEqual([25, 25])
  })

  it('keeps a single entry at 100%', () => {
    expect(distributionShares([{ id: 'only', value: 103977 }], 103977)[0].percentage).toBe(100)
  })

  it('returns no shares without a valid positive total', () => {
    expect(distributionShares([{ id: 'a', value: 10 }], 0)).toEqual([])
    expect(distributionShares([{ id: 'a', value: 10 }], -5)).toEqual([])
    expect(distributionShares([{ id: 'a', value: 10 }], Number.NaN)).toEqual([])
    expect(distributionShares([], 100)).toEqual([])
  })

  it('clamps negative or excessive values for presentation only', () => {
    const shares = distributionShares(
      [
        { id: 'negative', value: -50 },
        { id: 'excess', value: 150 },
        { id: 'invalid', value: 'n/a' },
      ],
      100,
    )
    expect(shares.map(({ percentage }) => percentage)).toEqual([0, 100, 0])
    expect(shares[0].value).toBe(-50)
  })

  it('builds composition shares from positive entries only', () => {
    const shares = positiveCompositionShares([
      { id: 'a', value: 300 },
      { id: 'zero', value: 0 },
      { id: 'b', value: 100 },
    ])
    expect(shares.map(({ id, percentage }) => [id, percentage])).toEqual([
      ['a', 75],
      ['b', 25],
    ])
  })
})
