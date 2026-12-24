import { describe, expect, it } from 'vitest'
import {
  availableWealthOfPoint,
  findCoverageTargetMonth,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  buildRetirementStart,
  calendarYearAtProjectionMonth,
  defaultRetirementYear,
  retirementGrowthFactors,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'
import { projectRetirement } from '../../../functions/shared/plan/retirement-withdrawals.js'

describe('retirement year to projection month', () => {
  const month = (asOfDate, retirementYear, extra = {}) =>
    retirementMonthForYear({ asOfDate, retirementYear, ...extra })

  it('is month 0 for the current year: retire from the valuation date', () => {
    expect(month('2026-12-24', 2026)).toEqual({
      valid: true,
      reason: null,
      month: 0,
      calendarYear: 2026,
    })
  })

  it('maps a future year to the January of that year, counted from the valuation month', () => {
    expect(month('2026-12-24', 2027).month).toBe(1)
    expect(month('2026-01-15', 2027).month).toBe(12)
    expect(month('2026-06-30', 2052).month).toBe(26 * 12 - 5)
  })

  it('does not confuse the calendar year with the number of years from today', () => {
    // 2052 is 26 calendar years ahead, not the last point of a 20 year horizon.
    expect(month('2026-01-01', 2052).month).toBe(312)
    expect(month('2026-01-01', 2052).month).toBeGreaterThan(20 * 12)
  })

  it('rejects past years, non-integer years and years beyond the projection', () => {
    expect(month('2026-12-24', 2025)).toMatchObject({ valid: false, reason: 'past' })
    expect(month('2026-12-24', 2030.5)).toMatchObject({ valid: false, reason: 'invalid' })
    expect(month('2026-12-24', null)).toMatchObject({ valid: false, reason: 'invalid' })
    expect(month('2026-01-01', 2076)).toMatchObject({ valid: true, month: 600 })
    expect(month('2026-01-01', 2077)).toMatchObject({ valid: false, reason: 'beyondProjection' })
  })

  it('needs a valid valuation date', () => {
    expect(() => month('soon', 2030)).toThrow(RangeError)
  })

  it('reads the calendar year of a projection month', () => {
    expect(calendarYearAtProjectionMonth('2026-12-24', 0)).toBe(2026)
    expect(calendarYearAtProjectionMonth('2026-12-24', 1)).toBe(2027)
    expect(calendarYearAtProjectionMonth('2026-03-01', 9)).toBe(2026)
    expect(calendarYearAtProjectionMonth('2026-03-01', 10)).toBe(2027)
  })
})

describe('default retirement year', () => {
  it('is today when the Freedom goal is already met', () => {
    expect(defaultRetirementYear({ asOfDate: '2026-12-24', reachedMonth: 0 })).toEqual({
      year: 2026,
      source: 'today',
    })
  })

  it('never anticipates the month the goal is reached', () => {
    // Reached in March 2035: January 2035 is earlier, so retirement starts in 2036.
    const reached = 2035 * 12 + 2 - (2026 * 12 + 5)
    expect(defaultRetirementYear({ asOfDate: '2026-06-10', reachedMonth: reached })).toEqual({
      year: 2036,
      source: 'milestone',
    })
  })

  it('keeps the year when the goal is reached in January', () => {
    const reached = 2035 * 12 - (2026 * 12 + 5)
    expect(defaultRetirementYear({ asOfDate: '2026-06-10', reachedMonth: reached })).toEqual({
      year: 2035,
      source: 'milestone',
    })
  })

  it('falls back to the end of the horizon, labeled, without inventing an achievement date', () => {
    expect(
      defaultRetirementYear({ asOfDate: '2026-12-24', reachedMonth: null, horizonYears: 20 }),
    ).toEqual({
      year: 2046,
      source: 'horizon',
    })
  })
})

describe('retirement start from the accumulation projection', () => {
  const input = {
    startingPosition: {
      cash: 20_000,
      investmentBalances: {
        stockMarket: 100_000,
        realEstate: 50_000,
        businessEquity: 30_000,
        crypto: 10_000,
      },
    },
    scenario: {
      allocation: { cash: 20, invest: 80, debt: 0 },
      investmentMix: { stockMarket: { allocation: 70 }, businessEquity: { allocation: 30 } },
      investmentReturns: { stockMarket: 7, realEstate: 4, businessEquity: 9, crypto: 10 },
      cashAnnualReturnPercent: 2,
      inflationAnnualPercent: 2,
      horizonYears: 10,
    },
    simulatedMonthlySavings: 1_000,
    simulatedMonthlyCost: 2_500,
  }
  const points = (extra = {}) =>
    simulateAllocationStrategy({ ...input, scenario: { ...input.scenario, ...extra } }).strategy
      .monthlyPoints

  it('starts from exactly the Available Wealth and the Cost of Life Freedom shows at that month', () => {
    const point = points()[120]
    const start = buildRetirementStart(point)
    expect(start.startingPortfolio).toBe(availableWealthOfPoint(point))
    expect(start.annualCost).toBe(point.inflationAdjustedAnnualCost)
    expect(start.month).toBe(120)
  })

  it('leaves Business equity out of the portfolio', () => {
    const point = points()[60]
    const { balances, startingPortfolio } = buildRetirementStart(point)
    expect(balances).not.toHaveProperty('businessEquity')
    const total = Object.values(balances).reduce((sum, value) => sum + value, 0)
    expect(total).toBeCloseTo(startingPortfolio, 1)
    expect(startingPortfolio).toBeLessThan(point.value)
  })

  it('month 0 is the real snapshot', () => {
    const start = buildRetirementStart(points()[0])
    expect(start.startingPortfolio).toBe(20_000 + 100_000 + 50_000 + 10_000)
    expect(start.annualCost).toBe(30_000)
  })

  it('applies inflation to the Cost of Life once, and the freed installments when they are saved', () => {
    const debts = [{ id: 'loan', balance: 12_000, annualInterestRate: 0, monthlyPayment: 500 }]
    const withDebts = (mode) => {
      const result = simulateAllocationStrategy({
        ...input,
        debts,
        scenario: {
          ...input.scenario,
          allocation: { cash: 20, invest: 60, debt: 20 },
          freedDebtPayments: mode,
        },
      })
      return result.strategy.monthlyPoints
    }
    const spend = withDebts('spend')
    const save = withDebts('save')
    // The debt is repaid in month 24: the installments leave Cost of Life from month 25 when saved.
    expect(buildRetirementStart(spend[60]).annualCost).toBeCloseTo(2_500 * 12 * 1.02 ** 5, 0)
    expect(buildRetirementStart(save[60]).annualCost).toBeCloseTo(2_000 * 12 * 1.02 ** 5, 0)
    expect(buildRetirementStart(save[12]).annualCost).toBeCloseTo(2_500 * 12 * 1.02, 0)
  })

  it('lets a longer projection run without changing the months it already had', () => {
    const short = points({ horizonYears: 10 })
    const long = points({ horizonYears: 30 })
    expect(long.slice(0, short.length)).toEqual(short)
  })

  it('reaches the same Freedom month whatever the horizon of the temporary projection', () => {
    const month = (monthlyPoints) =>
      findCoverageTargetMonth({ monthlyPoints, currentPeriodCost: 30_000, target: 6 })
    expect(month(points({ horizonYears: 30 }))).toBe(month(points({ horizonYears: 20 })))
  })
})

describe('manual starting portfolio', () => {
  const reference = { cash: 100, stockMarket: 300, realEstate: 600 }

  it('keeps the proportions of the reference composition', () => {
    const { balances, source } = scaleRetirementBalances({ reference, total: 2_000 })
    expect(source).toBe('reference')
    expect(balances.cash).toBeCloseTo(200)
    expect(balances.stockMarket).toBeCloseTo(600)
    expect(balances.realEstate).toBeCloseTo(1_200)
    expect(Object.values(balances).reduce((sum, value) => sum + value, 0)).toBeCloseTo(2_000)
  })

  it('uses the investment mix, labeled, without a reference composition', () => {
    const { balances, source } = scaleRetirementBalances({
      reference: {},
      total: 1_000,
      investmentMix: {
        stockMarket: { allocation: 75 },
        businessEquity: { allocation: 10 },
        crypto: { allocation: 25 },
      },
    })
    expect(source).toBe('investmentMix')
    // Business equity is not part of Available Wealth: the rest is renormalized.
    expect(balances.stockMarket).toBeCloseTo(750)
    expect(balances.crypto).toBeCloseTo(250)
  })

  it('falls back to the stock market when nothing else says how to invest it', () => {
    const { balances, source } = scaleRetirementBalances({ total: 500 })
    expect(source).toBe('stockMarket')
    expect(balances.stockMarket).toBe(500)
  })

  it('never produces a negative or non-finite composition', () => {
    const { balances } = scaleRetirementBalances({ reference, total: -5 })
    expect(Object.values(balances).every((value) => value === 0)).toBe(true)
  })
})

describe('deterministic retirement growth', () => {
  it('compounds the same annual returns as the accumulation', () => {
    const factors = retirementGrowthFactors({
      investmentReturns: { stockMarket: 7, realEstate: 4 },
      cashAnnualReturnPercent: 2,
    })
    expect(factors.stockMarket).toBeCloseTo(1.07, 12)
    expect(factors.realEstate).toBeCloseTo(1.04, 12)
    expect(factors.cash).toBeCloseTo(1.02, 12)
    expect(factors.fixedIncome).toBeCloseTo(1.025, 12)
  })

  it('projects a retirement from the start of the accumulation', () => {
    const point = {
      month: 0,
      cash: 0,
      investmentBalances: { stockMarket: 500_000 },
      inflationAdjustedAnnualCost: 25_000,
      inflationFactor: 1,
    }
    const start = buildRetirementStart(point)
    const factors = retirementGrowthFactors({ investmentReturns: { stockMarket: 7 } })
    const { years } = projectRetirement(
      {
        balances: start.balances,
        annualCostAtRetirement: start.annualCost,
        annualOtherIncomeAtRetirement: 5_000,
        withdrawalRatePercent: 4,
        inflationAnnualPercent: 2,
        years: 2,
      },
      { growthFactorsForYear: () => factors },
    )
    expect(years[0].closingPortfolio).toBeCloseTo(513_600, 4)
  })
})
