import { describe, expect, it } from 'vitest'
import {
  buildRetirementStart,
  calendarYearAtProjectionMonth,
  defaultRetirementYear,
  minimumRetirementYear,
  projectedCostBasis,
  retirementDebtPayments,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'

describe('retirement year to projection month', () => {
  const month = (asOfDate, retirementYear, extra = {}) =>
    retirementMonthForYear({ asOfDate, retirementYear, ...extra })

  it('starts next year at the earliest: this 1 January has already passed', () => {
    for (const asOfDate of ['2026-01-01', '2026-12-31']) {
      expect(minimumRetirementYear(asOfDate)).toBe(2027)
      expect(month(asOfDate, 2026)).toEqual({ valid: false, reason: 'yearTooEarly', month: null })
      expect(month(asOfDate, 2027)).toMatchObject({ valid: true, calendarYear: 2027 })
    }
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
    expect(month('2026-12-24', 2025)).toMatchObject({ valid: false, reason: 'yearTooEarly' })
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

const point = {
  month: 60,
  cash: 20_000,
  costOfLife: 3_100,
  recurringExpenses: 2_500,
  balances: { stockMarket: 100_000, crypto: 10_000, realEstate: 50_000, businessEquity: 30_000 },
}

describe('retirement start from the accumulation projection', () => {
  it('takes the financial investments, the cash and the nominal Cost of Life of that month', () => {
    expect(buildRetirementStart(point)).toEqual({
      month: 60,
      balances: { stockMarket: 100_000, fixedIncome: 0, crypto: 10_000, other: 0 },
      investmentPortfolio: 110_000,
      cash: 20_000,
      annualCost: 37_200,
      recurringCost: 30_000,
      excluded: { realEstate: 50_000, businessEquity: 30_000 },
    })
  })
})

describe('retirement debt payments', () => {
  const loan = { id: 'loan', annualInterestRate: 0, monthlyPayment: 500, linkedPayment: 500 }
  // 18 payments are left at retirement.
  const pay = (options = {}) =>
    retirementDebtPayments({ debts: [loan], balances: { loan: 9_000 }, years: 4, ...options })

  it('ends with the debt', () => {
    expect(pay()).toEqual({
      payments: [6_000, 3_000, 0, 0],
      monthlyInstallments: 500,
      ids: ['loan'],
    })
  })

  it('goes on as spending that grows with inflation from the month after the last payment', () => {
    const { payments } = pay({ spendsFreedPayments: true, inflationPercent: 10 })
    expect(payments[0]).toBe(6_000)
    const released = Array.from({ length: 30 }, (_, index) => 500 * 1.1 ** (index / 12))
    const total = (values) => values.reduce((sum, value) => sum + value, 0)
    expect(payments[1]).toBeCloseTo(3_000 + total(released.slice(0, 6)), 6)
    expect(payments[2]).toBeCloseTo(total(released.slice(6, 18)), 6)
  })

  it('counts only the part an expense records and ignores repaid debts', () => {
    expect(pay({ debts: [{ ...loan, linkedPayment: 200 }] }).payments[0]).toBe(2_400)
    expect(pay({ balances: {} })).toEqual({
      payments: [0, 0, 0, 0],
      monthlyInstallments: 0,
      ids: [],
    })
  })

  it('adds what the last installment asks for beyond the regular one', () => {
    const short = {
      id: 'short',
      annualInterestRate: 0,
      monthlyPayment: 1_000,
      linkedPayment: 1_000,
      remainingPayments: 12,
    }
    const options = { debts: [short], balances: { short: 12_900 }, years: 2 }
    expect(retirementDebtPayments(options).payments).toEqual([12_900, 0])
    expect(retirementDebtPayments({ ...options, spendsFreedPayments: true }).payments).toEqual([
      12_900, 12_000,
    ])
  })

  it('settles the cents of the last contractual payment', () => {
    const { payments } = pay({
      debts: [{ ...loan, remainingPayments: 78 }],
      balances: { loan: 9_000.04 },
      month: 60,
    })
    expect(payments[1]).toBeCloseTo(3_000, 1)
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
  const initialPoint = { balances: { stockMarket: 100_000, fixedIncome: 20_000 } }
  // The projection starts with the basis at the value and adds what is put in.
  const later = { costBasis: { stockMarket: 118_000, fixedIncome: 26_000 } }

  it('takes the estimated gain of today out of the basis and keeps what was added', () => {
    const basis = projectedCostBasis({
      initialPoint,
      point: later,
      currentGainPercent: { stockMarket: 50, fixedIncome: 50 },
    })
    expect(basis).toEqual({ stockMarket: 68_000, fixedIncome: 16_000, crypto: 0, other: 0 })
  })

  it('raises the basis above the value with a loss today', () => {
    const { stockMarket } = projectedCostBasis({
      initialPoint,
      point: { costBasis: initialPoint.balances },
      currentGainPercent: { stockMarket: -20 },
    })
    expect(stockMarket).toBe(120_000)
  })
})
