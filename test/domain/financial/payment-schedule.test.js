import { describe, expect, it } from 'vitest'
import {
  buildAnnualDistributionSchedule,
  buildCycleSchedule,
  scaleMonthlyPattern,
  spreadAnnualAmount,
  sumMonthlyAmounts,
  summarizeAllocation,
} from '../../../functions/shared/core/payment-schedule.js'

const nonZero = (schedule) => Object.entries(schedule).filter(([, value]) => value > 0)

describe('payment schedule engine', () => {
  it('repeats a cycle from its reference month, crossing the year boundary', () => {
    expect(nonZero(buildCycleSchedule(100, 3, 'december')).map(([month]) => month)).toEqual([
      'march',
      'june',
      'september',
      'december',
    ])
    expect(nonZero(buildCycleSchedule(100, 2, 'february'))).toHaveLength(6)
    expect(nonZero(buildCycleSchedule(100, 12, 'june'))).toEqual([['june', 100]])
    expect(sumMonthlyAmounts(buildCycleSchedule(100, 1))).toBe(1200)
  })

  it('spreads annual amounts exactly, even when not divisible by twelve', () => {
    const schedule = spreadAnnualAmount(100)
    expect(sumMonthlyAmounts(schedule)).toBe(100)
    expect(schedule.january).toBe(8.34)
    expect(schedule.december).toBe(8.33)
    expect(sumMonthlyAmounts(spreadAnnualAmount(0.07))).toBe(0.07)
    expect(sumMonthlyAmounts(spreadAnnualAmount(0))).toBe(0)
  })

  it('places a yearly amount in a single month and rejects invalid input', () => {
    expect(nonZero(buildAnnualDistributionSchedule(240, 'june'))).toEqual([['june', 240]])
    expect(buildAnnualDistributionSchedule(240, 'smarch')).toBeNull()
    expect(spreadAnnualAmount(-1)).toBeNull()
  })

  it('reports under and over allocation', () => {
    const base = spreadAnnualAmount(1200)
    expect(summarizeAllocation(base, 1200)).toMatchObject({ status: 'complete', remaining: 0 })
    expect(summarizeAllocation({ ...base, january: 0 }, 1200)).toMatchObject({
      status: 'under',
      remaining: 100,
    })
    expect(summarizeAllocation({ ...base, january: 150 }, 1200)).toMatchObject({
      status: 'over',
      remaining: -50,
    })
  })

  it('scales a pattern proportionally and keeps the exact annual total', () => {
    const pattern = {
      ...spreadAnnualAmount(0),
      march: 240,
      june: 960,
      september: 480,
      december: 720,
    }
    expect(nonZero(scaleMonthlyPattern(pattern, 3000))).toEqual([
      ['march', 300],
      ['june', 1200],
      ['september', 600],
      ['december', 900],
    ])
    const awkward = scaleMonthlyPattern(
      { ...spreadAnnualAmount(0), march: 1, june: 1, september: 1 },
      100,
    )
    expect(sumMonthlyAmounts(awkward)).toBe(100)
    expect(awkward.march).toBe(33.34)
  })

  it('keeps a pattern usable at a zero annual amount and refuses an empty pattern', () => {
    const pattern = { ...spreadAnnualAmount(0), march: 100, june: 300 }
    expect(sumMonthlyAmounts(scaleMonthlyPattern(pattern, 0))).toBe(0)
    expect(scaleMonthlyPattern(spreadAnnualAmount(0), 500)).toBeNull()
  })
})
