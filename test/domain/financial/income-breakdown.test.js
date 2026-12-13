import { describe, expect, it } from 'vitest'
import { calculateIncomeBreakdown } from '../../../functions/shared/income/breakdown.js'
import {
  calculateIncomeMonthlySchedule,
  normalizeIncomeCalculationModel,
} from '../../../functions/shared/income/calculations.js'

const salary = (annualAmount) => ({ mode: 'annual_salary', annualAmount, paymentsPerYear: 12 })
const annual = (schedule) => Object.values(schedule).reduce((sum, value) => sum + value, 0)

describe('calculateIncomeBreakdown', () => {
  it('keeps the difference as a residual and the total unchanged', () => {
    const result = calculateIncomeBreakdown({ calculation: salary(60000) }, [
      { calculation: salary(30000) },
      { calculation: salary(18000) },
    ])
    expect(result.annual).toMatchObject({
      original: 60000,
      allocated: 48000,
      remaining: 12000,
      delta: 0,
    })
    expect(result.remainingCalculation).toEqual({
      mode: 'recurring',
      amount: 12000,
      frequency: 'yearly',
      distribution: 'spread',
    })
  })

  it('stores a cent-level calendar exactly instead of approximating it as an even spread', () => {
    const result = calculateIncomeBreakdown({ calculation: salary(60000) }, [
      { calculation: salary(30000) },
      { calculation: salary(20000) },
    ])
    expect(result.remainingCalculation.distribution).toBe('irregular')
    expect(calculateIncomeMonthlySchedule(result.remainingCalculation)).toEqual(result.remaining)
    expect(result.annual.remaining).toBe(10000)
  })

  it('leaves no residual when everything is assigned and raises the total when exceeded', () => {
    const exact = calculateIncomeBreakdown({ calculation: salary(60000) }, [
      { calculation: salary(30000) },
      { calculation: salary(30000) },
    ])
    expect(exact.annual.remaining).toBe(0)
    expect(exact.remainingCalculation.amount).toBe(0)
    const exceeded = calculateIncomeBreakdown({ calculation: salary(60000) }, [
      { calculation: salary(70000) },
    ])
    expect(exceeded.annual).toMatchObject({ remaining: 0, total: 70000, delta: 10000 })
  })

  it('works from a zero estimate', () => {
    const result = calculateIncomeBreakdown({ calculation: salary(0) }, [
      { calculation: salary(1200) },
    ])
    expect(result.annual).toMatchObject({ original: 0, remaining: 0, total: 1200, delta: 1200 })
  })

  it('preserves the monthly calendar of what remains', () => {
    const original = {
      mode: 'monthly_schedule',
      monthlyAmount: 1000,
      extrasByMonth: { june: 1000, december: 1000 },
    }
    const known = { mode: 'recurring', amount: 6000, frequency: 'yearly', distribution: 'spread' }
    const result = calculateIncomeBreakdown({ calculation: original }, [{ calculation: known }])
    expect(result.remaining).toEqual({
      january: 500,
      february: 500,
      march: 500,
      april: 500,
      may: 500,
      june: 1500,
      july: 500,
      august: 500,
      september: 500,
      october: 500,
      november: 500,
      december: 1500,
    })
    const stored = normalizeIncomeCalculationModel(result.remainingCalculation)
    expect(stored).not.toBeNull()
    expect(calculateIncomeMonthlySchedule(stored)).toEqual(result.remaining)
    expect(annual(calculateIncomeMonthlySchedule(stored))).toBe(result.annual.remaining)
  })

  it('reproduces a one-time income exactly when part of it is assigned', () => {
    const result = calculateIncomeBreakdown(
      { calculation: { mode: 'one_time', amount: 1000, month: 'march' } },
      [{ calculation: { mode: 'one_time', amount: 400, month: 'march' } }],
    )
    expect(calculateIncomeMonthlySchedule(result.remainingCalculation).march).toBe(600)
    expect(result.annual.remaining).toBe(600)
  })

  it('rejects an incomplete calculation', () => {
    expect(() => calculateIncomeBreakdown({ calculation: salary(1) }, [])).toThrow(/complete/)
    expect(() =>
      calculateIncomeBreakdown({ calculation: salary(1) }, [{ calculation: {} }]),
    ).toThrow(/complete/)
  })
})
