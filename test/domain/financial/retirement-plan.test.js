import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RETIREMENT_STATE,
  buildRetirementPlan,
  normalizeRetirementState,
} from '../../../src/domain/financial/retirement-plan.js'
import {
  availableWealthOfPoint,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'

const input = {
  startingPosition: {
    cash: 40_000,
    investmentBalances: { stockMarket: 200_000, realEstate: 100_000, businessEquity: 50_000 },
  },
  scenario: {
    allocation: { cash: 20, invest: 80, debt: 0 },
    investmentMix: { stockMarket: { allocation: 100 } },
    investmentReturns: { stockMarket: 7, realEstate: 4 },
    cashAnnualReturnPercent: 2,
    inflationAnnualPercent: 2,
    horizonYears: 10,
  },
  simulatedMonthlySavings: 2_000,
  simulatedMonthlyCost: 3_000,
}
const scenarioOf = (overrides = {}) => ({ ...input.scenario, ...overrides })

function plan(
  state = {},
  { asOfDate = '2026-01-01', reachedMonth = null, horizon = 10, liabilities, extra } = {},
) {
  const projections = []
  const result = buildRetirementPlan({
    state: { ...DEFAULT_RETIREMENT_STATE, ...state },
    asOfDate,
    reachedMonth,
    horizonYears: horizon,
    liabilities,
    scenario: input.scenario,
    projectionUntil: (months) => {
      const years = Math.max(horizon, Math.ceil(months / 12))
      projections.push(years)
      const run = simulateAllocationStrategy({
        ...input,
        scenario: { ...input.scenario, horizonYears: years },
        ...extra,
      })
      return { monthlyPoints: run.strategy.monthlyPoints, debtPlan: run.debtPlan }
    },
  })
  return { result, projections }
}

describe('Retirement plan: linked values', () => {
  it('starts from the Available Wealth and the Cost of Life of the retirement month', () => {
    const { result } = plan({ retirementYear: 2036 })
    const points = simulateAllocationStrategy({ ...input, scenario: scenarioOf() }).strategy
      .monthlyPoints
    expect(result.status).toBe('ready')
    expect(result.month).toBe(120)
    expect(result.linked).toEqual({ startingPortfolio: true, annualCost: true })
    expect(result.effective.startingPortfolio).toBe(availableWealthOfPoint(points[120]))
    expect(result.effective.annualCost).toBe(points[120].inflationAdjustedAnnualCost)
    // The numerator and the denominator of Freedom at that month, nominal.
    expect(result.result.inputs.startingPortfolio).toBeCloseTo(
      result.reference.startingPortfolio,
      1,
    )
  })

  it('runs a temporary projection for a year beyond the saved horizon, without touching it', () => {
    const { result, projections } = plan({ retirementYear: 2052 }, { horizon: 10 })
    expect(result.month).toBe(26 * 12)
    expect(projections).toEqual([26])
    // The saved scenario is not changed: the input object is the same one.
    expect(input.scenario.horizonYears).toBe(10)
  })

  it('does not equal the last point of the saved horizon', () => {
    const inside = plan({ retirementYear: 2036 }).result
    const beyond = plan({ retirementYear: 2052 }).result
    expect(beyond.reference.startingPortfolio).toBeGreaterThan(inside.reference.startingPortfolio)
  })

  it('retires from today with the current snapshot', () => {
    const { result } = plan({ retirementYear: 2026 })
    expect(result.month).toBe(0)
    expect(result.reference.startingPortfolio).toBe(40_000 + 200_000 + 100_000)
    expect(result.reference.annualCost).toBe(36_000)
  })

  it('takes Business equity out of the portfolio', () => {
    const { result } = plan({ retirementYear: 2026 })
    expect(result.composition.balances).not.toHaveProperty('businessEquity')
  })

  it('names where the default year comes from and keeps a manual year as manual', () => {
    expect(plan({}, { reachedMonth: 0 }).result).toMatchObject({ year: 2026, yearSource: 'today' })
    expect(plan({}, { reachedMonth: 100 }).result.yearSource).toBe('milestone')
    expect(plan({}).result).toMatchObject({ year: 2036, yearSource: 'horizon' })
    expect(plan({ retirementYear: 2040 }).result).toMatchObject({
      year: 2040,
      yearSource: 'manual',
    })
  })

  it('is unavailable, not extrapolated, for a year the projection cannot reach', () => {
    expect(plan({ retirementYear: 2090 }).result).toMatchObject({
      status: 'unavailable',
      reason: 'beyondProjection',
    })
    expect(plan({ retirementYear: 2020 }).result).toMatchObject({
      status: 'unavailable',
      reason: 'past',
    })
  })
})

describe('Retirement plan: manual values', () => {
  it('keeps a manual portfolio and cost when the year changes, and updates the linked ones', () => {
    const first = plan({ retirementYear: 2036, startingPortfolio: 900_000 }).result
    const later = plan({ retirementYear: 2040, startingPortfolio: 900_000 }).result
    expect(first.effective.startingPortfolio).toBe(900_000)
    expect(later.effective.startingPortfolio).toBe(900_000)
    expect(later.effective.annualCost).toBeGreaterThan(first.effective.annualCost)
    expect(later.linked).toEqual({ startingPortfolio: false, annualCost: true })
  })

  it('is manual even when the figure equals the projection', () => {
    const linked = plan({ retirementYear: 2036 }).result
    const manual = plan({
      retirementYear: 2036,
      startingPortfolio: linked.reference.startingPortfolio,
    }).result
    expect(manual.effective.startingPortfolio).toBe(linked.effective.startingPortfolio)
    expect(manual.linked.startingPortfolio).toBe(false)
    expect(linked.linked.startingPortfolio).toBe(true)
  })

  it('does not index a manual cost again', () => {
    const { result } = plan({ retirementYear: 2040, annualCost: 60_000 })
    expect(result.effective.annualCost).toBe(60_000)
    expect(result.result.years[0].cost).toBe(60_000)
  })

  it('spreads a manual portfolio over the composition of the projection', () => {
    const linked = plan({ retirementYear: 2036 }).result
    const manual = plan({
      retirementYear: 2036,
      startingPortfolio: linked.reference.startingPortfolio * 2,
    }).result
    const share = (r, type) => r.composition.balances[type] / r.result.inputs.startingPortfolio
    expect(share(manual, 'stockMarket')).toBeCloseTo(share(linked, 'stockMarket'), 9)
    expect(manual.result.inputs.startingPortfolio).toBeCloseTo(
      linked.reference.startingPortfolio * 2,
      4,
    )
  })

  it('only changes the cost when only the cost is overridden', () => {
    const linked = plan({ retirementYear: 2036 }).result
    const manual = plan({ retirementYear: 2036, annualCost: 90_000 }).result
    expect(manual.effective.startingPortfolio).toBe(linked.effective.startingPortfolio)
    expect(manual.linked).toEqual({ startingPortfolio: true, annualCost: false })
  })

  it('passes the other income, strategy, rate and duration to the engine', () => {
    const { result } = plan({
      retirementYear: 2036,
      otherIncome: 12_000,
      strategy: 'percentage',
      ratePercent: 3.5,
      years: 40,
    })
    expect(result.result.inputs).toMatchObject({
      annualOtherIncomeAtRetirement: 12_000,
      strategy: 'percentage',
      withdrawalRatePercent: 3.5,
      years: 40,
    })
    expect(result.result.years).toHaveLength(40)
  })
})

describe('Retirement plan: warnings', () => {
  it('warns about debts that are still there when retirement starts, and about unmodeled ones', () => {
    const none = plan({ retirementYear: 2036 }).result.warnings
    expect(none.debtPending).toBe(false)
    const unmodeled = plan(
      { retirementYear: 2036 },
      { liabilities: { present: true, allModeled: false } },
    ).result
    expect(unmodeled.warnings.debtPending).toBe(true)
  })

  it('does not warn when every debt is repaid before retirement', () => {
    const debts = [{ id: 'loan', balance: 6_000, annualInterestRate: 0, monthlyPayment: 500 }]
    const repaid = plan(
      { retirementYear: 2036 },
      { liabilities: { present: true, allModeled: true }, extra: { debts } },
    ).result
    expect(repaid.warnings.debtPending).toBe(false)
    const pending = plan(
      { retirementYear: 2026 },
      { liabilities: { present: true, allModeled: true }, extra: { debts } },
    ).result
    expect(pending.warnings.debtPending).toBe(true)
  })

  it('flags real estate, a high Cash share and an empty portfolio', () => {
    expect(plan({ retirementYear: 2026 }).result.warnings.realEstate).toBe(true)
    expect(plan({ retirementYear: 2026 }).result.warnings.highCash).toBe(false)
    const cashHeavy = plan({ retirementYear: 2026, startingPortfolio: 0 }).result.warnings
    expect(cashHeavy.zeroPortfolio).toBe(true)
  })
})

describe('Retirement state', () => {
  it('accepts valid edits and ignores invalid ones', () => {
    const state = normalizeRetirementState({ ratePercent: 3.5, years: 40 })
    expect(state).toMatchObject({ ratePercent: 3.5, years: 40 })
    expect(normalizeRetirementState({ ratePercent: 12 }, state).ratePercent).toBe(3.5)
    expect(normalizeRetirementState({ years: 25 }, state).years).toBe(40)
    expect(normalizeRetirementState({ strategy: 'magic' }, state).strategy).toBe('fixed')
    expect(normalizeRetirementState({ startingPortfolio: -1 }, state).startingPortfolio).toBeNull()
    expect(normalizeRetirementState({ annualCost: NaN }, state).annualCost).toBeNull()
  })

  it('resets a field to linked with null', () => {
    const manual = normalizeRetirementState({ startingPortfolio: 500_000 })
    expect(
      normalizeRetirementState({ startingPortfolio: null }, manual).startingPortfolio,
    ).toBeNull()
  })
})
