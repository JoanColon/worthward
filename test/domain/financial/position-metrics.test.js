import { describe, expect, it } from 'vitest'
import {
  calculateCostOfLifeRatioPercent,
  calculateFundedYears,
  calculateSafetyCoverageMonths,
  calculateSavingsCapacity,
  calculateSavingsRatePercent,
} from '../../../functions/shared/positions/metrics.js'

describe('position metrics', () => {
  it('calculates savings capacity without imposing a consumer rounding policy', () => {
    expect(calculateSavingsCapacity(10.129, 3)).toBeCloseTo(7.129)
  })

  it('calculates dashboard ratios as whole percentages', () => {
    expect(calculateSavingsRatePercent(250, 1_000)).toBe(25)
    expect(calculateCostOfLifeRatioPercent(750, 1_000)).toBe(75)
  })

  it('returns null, not zero, when the denominator makes the metric undefined', () => {
    expect(calculateSavingsRatePercent(250, 0)).toBeNull()
    expect(calculateSavingsRatePercent(250, -10)).toBeNull()
    expect(calculateCostOfLifeRatioPercent(750, 0)).toBeNull()
    expect(calculateSafetyCoverageMonths(5_000, 0)).toBeNull()
    expect(calculateFundedYears(50_000, 0)).toBeNull()
  })

  it('keeps an explicit zero numerator as a real zero', () => {
    expect(calculateSavingsRatePercent(0, 1_000)).toBe(0)
    expect(calculateCostOfLifeRatioPercent(0, 1_000)).toBe(0)
    expect(calculateSafetyCoverageMonths(0, 12_000)).toBe(0)
    expect(calculateFundedYears(0, 12_000)).toBe(0)
    expect(calculateSafetyCoverageMonths(3_000, 12_000)).toBe(3)
  })

  it('calculates non-negative funded years from annual cost of life', () => {
    expect(calculateFundedYears(50_000, 20_000)).toBe(2.5)
    expect(calculateFundedYears(-1_000, 20_000)).toBe(0)
  })
})
