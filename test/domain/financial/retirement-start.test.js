import { describe, expect, it } from 'vitest'
import {
  findCoverageTargetMonth,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  buildRetirementStart,
  calendarYearAtProjectionMonth,
  defaultRetirementYear,
  projectedCostBasis,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'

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
  it('is the current year plus the horizon of the scenario', () => {
    expect(defaultRetirementYear({ asOfDate: '2026-12-24', horizonYears: 15 })).toEqual({
      year: 2041,
      source: 'horizon',
    })
    expect(defaultRetirementYear({ asOfDate: '2026-01-01', horizonYears: 20 }).year).toBe(2046)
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

  it('starts from the financial investments, the cash and the Cost of Life of that month', () => {
    const point = points()[120]
    const start = buildRetirementStart(point)
    expect(start.cash).toBe(point.cash)
    expect(start.annualCost).toBe(point.inflationAdjustedAnnualCost)
    expect(start.month).toBe(120)
    const financial = ['stockMarket', 'fixedIncome', 'crypto', 'other'].reduce(
      (sum, type) => sum + (point.investmentBalances[type] || 0),
      0,
    )
    expect(start.investmentPortfolio).toBeCloseTo(financial, 1)
  })

  it('leaves cash, investment real estate and Business equity out of the portfolio', () => {
    const point = points()[60]
    const { balances, investmentPortfolio, excluded } = buildRetirementStart(point)
    expect(Object.keys(balances).sort()).toEqual(['crypto', 'fixedIncome', 'other', 'stockMarket'])
    expect(excluded.realEstate).toBe(point.investmentBalances.realEstate)
    expect(excluded.businessEquity).toBe(point.investmentBalances.businessEquity)
    expect(excluded.realEstate).toBeGreaterThan(0)
    expect(investmentPortfolio).toBeLessThan(point.value)
    expect(
      investmentPortfolio + excluded.realEstate + excluded.businessEquity + point.cash,
    ).toBeCloseTo(point.value, 1)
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
  const reference = { cash: 100, stockMarket: 300, crypto: 100, realEstate: 600 }

  it('keeps the proportions of the financial investments and ignores cash and real estate', () => {
    const { balances, source } = scaleRetirementBalances({ reference, total: 2_000 })
    expect(source).toBe('reference')
    expect(balances.stockMarket).toBeCloseTo(1_500)
    expect(balances.crypto).toBeCloseTo(500)
    expect(balances).not.toHaveProperty('cash')
    expect(balances).not.toHaveProperty('realEstate')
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
    // Business equity is not part of the portfolio: the rest is renormalized.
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

describe('projected cost basis', () => {
  const run = (returns) =>
    simulateAllocationStrategy({
      startingPosition: {
        cash: 0,
        investmentBalances: { stockMarket: 100_000, fixedIncome: 20_000 },
      },
      scenario: {
        allocation: { cash: 0, invest: 100, debt: 0 },
        investmentMix: { stockMarket: { allocation: 75 }, fixedIncome: { allocation: 25 } },
        investmentReturns: returns,
        horizonYears: 5,
      },
      simulatedMonthlySavings: 1_000,
      simulatedMonthlyCost: 2_000,
    }).strategy.monthlyPoints

  it('records the contributions by class without growth, whatever the market does', () => {
    const flat = run({ stockMarket: 0, fixedIncome: 0 })
    const rising = run({ stockMarket: 12, fixedIncome: 5 })
    expect(flat[24].investmentContributedBalances.stockMarket).toBeCloseTo(18_000, 0)
    expect(flat[24].investmentContributedBalances.fixedIncome).toBeCloseTo(6_000, 0)
    expect(rising[24].investmentContributedBalances).toEqual(flat[24].investmentContributedBalances)
    expect(rising[24].investmentBalances.stockMarket).toBeGreaterThan(
      flat[24].investmentBalances.stockMarket,
    )
    expect(flat[0].investmentContributedBalances.stockMarket).toBe(0)
  })

  it('adds the estimated basis of today to the new money and never grows with the market', () => {
    const points = run({ stockMarket: 12, fixedIncome: 5 })
    const basis = projectedCostBasis({
      initialPoint: points[0],
      point: points[24],
      currentGainPercent: { stockMarket: 50, fixedIncome: 50 },
    })
    expect(basis.stockMarket).toBeCloseTo(50_000 + 18_000, 0)
    expect(basis.fixedIncome).toBeCloseTo(10_000 + 6_000, 0)
    expect(basis.crypto).toBe(0)
    // A loss today (negative gain) raises the basis above the value.
    expect(
      projectedCostBasis({
        initialPoint: points[0],
        point: points[0],
        currentGainPercent: { stockMarket: -20 },
      }).stockMarket,
    ).toBeCloseTo(120_000)
  })
})
