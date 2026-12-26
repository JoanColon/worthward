import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RETIREMENT_STATE,
  buildRetirementPlan,
  normalizeRetirementState,
} from '../../../src/domain/financial/retirement-plan.js'
import { buildRetirementReference } from '../../../src/domain/financial/retirement-reference.js'
import { simulateAllocationStrategy } from '../../../functions/shared/plan/strategy-simulation.js'

const input = {
  startingPosition: {
    cash: 40_000,
    investmentBalances: {
      stockMarket: 200_000,
      fixedIncome: 50_000,
      realEstate: 100_000,
      businessEquity: 50_000,
    },
  },
  scenario: {
    allocation: { cash: 20, invest: 80, debt: 0 },
    investmentMix: { stockMarket: { allocation: 100 } },
    investmentReturns: { stockMarket: 7, fixedIncome: 2, realEstate: 4 },
    cashAnnualReturnPercent: 2,
    inflationAnnualPercent: 2,
    horizonYears: 10,
  },
  simulatedMonthlySavings: 2_000,
  simulatedMonthlyCost: 3_000,
}

const emptyReference = {
  dividendSources: [],
  unassignedDividends: [],
  rentalSources: [],
  dividendYieldPercent: {},
  currentDividends: 0,
  reconciledLiabilityIds: [],
}

function plan(state = {}, options = {}) {
  const {
    asOfDate = '2026-01-01',
    horizon = 10,
    reference = emptyReference,
    debtInputs = [],
    extra,
    liabilities,
    scenario = input.scenario,
  } = options
  return buildRetirementPlan({
    state: { ...DEFAULT_RETIREMENT_STATE, ...state },
    asOfDate,
    horizonYears: horizon,
    liabilities,
    scenario,
    reference,
    debtInputs,
    projectionUntil: (months) => {
      const years = Math.max(horizon, Math.ceil(months / 12))
      const run = simulateAllocationStrategy({
        ...input,
        scenario: { ...input.scenario, horizonYears: years },
        ...extra,
      })
      return { monthlyPoints: run.strategy.monthlyPoints, debtPlan: run.debtPlan }
    },
  })
}
const pointAt = (month, extra = {}) =>
  simulateAllocationStrategy({ ...input, ...extra }).strategy.monthlyPoints[month]

describe('Retirement plan: linked values', () => {
  it('splits the projection into financial investments, cash and what is left out', () => {
    const result = plan({ retirementYear: 2036 })
    const point = pointAt(120)
    expect(result.status).toBe('ready')
    expect(result.month).toBe(120)
    const financial = point.investmentBalances.stockMarket + point.investmentBalances.fixedIncome
    expect(result.effective.investmentPortfolio).toBeCloseTo(financial, 1)
    expect(result.effective.cash).toBeCloseTo(point.cash, 1)
    expect(result.effective.annualCost).toBe(point.inflationAdjustedAnnualCost)
    expect(result.excluded.realEstate).toBe(point.investmentBalances.realEstate)
    expect(result.warnings.excludedAssets).toBe(true)
    // The cash and the property are not in the portfolio the engine sells.
    expect(result.result.summary.initialInvestmentPortfolio).toBeCloseTo(financial, 1)
    expect(result.result.summary.initialCashReserve).toBeCloseTo(point.cash, 1)
    expect(Object.values(result.linked).every(Boolean)).toBe(true)
  })

  it('does not change what the accumulation projects, whatever the retirement hypotheses are', () => {
    const before = structuredClone(pointAt(120))
    plan({ retirementYear: 2036, returnPercent: { stockMarket: 1 }, inflationPercent: 9 })
    expect(pointAt(120)).toEqual(before)
  })

  it('starts the retirement hypotheses from the scenario without sharing them', () => {
    const result = plan({ retirementYear: 2036 })
    expect(result.effective).toMatchObject({
      inflationPercent: 2,
      cashReturnPercent: 2,
    })
    const edited = plan({ retirementYear: 2036, inflationPercent: 3, cashReturnPercent: 0.5 })
    expect(edited.effective).toMatchObject({ inflationPercent: 3, cashReturnPercent: 0.5 })
    expect(edited.linked.inflation).toBe(false)
    expect(edited.result.inputs.inflationAnnualPercent).toBe(3)
  })

  it('uses the default retirement year and reports a past year as unavailable', () => {
    expect(plan({}, { horizon: 10 })).toMatchObject({ year: 2036, yearSource: 'horizon' })
    // It follows the horizon of the scenario while it is linked, and a manual year is respected.
    expect(plan({}, { horizon: 15 }).year).toBe(2041)
    expect(plan({ retirementYear: 2038 }, { horizon: 15 })).toMatchObject({
      year: 2038,
      yearSource: 'manual',
    })
    expect(plan({ retirementYear: 2020 })).toMatchObject({ status: 'unavailable', reason: 'past' })
  })
})

describe('Retirement plan: manual values', () => {
  it('scales a manual portfolio over the financial classes only', () => {
    const linked = plan({ retirementYear: 2036 })
    const manual = plan({ retirementYear: 2036, startingPortfolio: 1_000_000 })
    const [stock, fixed] = ['stockMarket', 'fixedIncome'].map(
      (type) => linked.composition.balances[type],
    )
    expect(manual.linked.startingPortfolio).toBe(false)
    expect(manual.composition.balances.stockMarket).toBeCloseTo(
      (1_000_000 * stock) / (stock + fixed),
    )
    expect(manual.composition.balances.fixedIncome).toBeCloseTo(
      (1_000_000 * fixed) / (stock + fixed),
    )
    expect(manual.composition.balances).not.toHaveProperty('cash')
    expect(manual.composition.balances).not.toHaveProperty('realEstate')
    expect(manual.result.summary.initialInvestmentPortfolio).toBeCloseTo(1_000_000)
    // The cash is independent: changing the portfolio does not move it.
    expect(manual.result.summary.initialCashReserve).toBeCloseTo(linked.effective.cash)
  })

  it('keeps a manual cash reserve and a manual Cost of Life', () => {
    const result = plan({ retirementYear: 2036, startingCash: 5_000, annualCost: 24_000 })
    expect(result.linked).toMatchObject({ startingCash: false, annualCost: false })
    expect(result.result.summary.initialCashReserve).toBe(5_000)
    expect(result.result.summary.initialExpenses).toBe(24_000)
  })

  it('can restore the linked values', () => {
    const state = normalizeRetirementState({ startingPortfolio: 5 })
    const back = normalizeRetirementState({ startingPortfolio: null }, state)
    expect(back.startingPortfolio).toBeNull()
  })
})

describe('Retirement plan: dividends and return model', () => {
  const reference = {
    ...emptyReference,
    dividendYieldPercent: { stockMarket: 3 },
    currentDividends: 1,
  }

  it('splits the total return into dividends and capital appreciation', () => {
    const result = plan({ retirementYear: 2036, returnPercent: { stockMarket: 8 } }, { reference })
    const stock = result.classes.find(({ type }) => type === 'stockMarket')
    expect(stock).toMatchObject({
      totalReturnPercent: 8,
      dividendYieldPercent: 3,
      capitalAppreciationPercent: 5,
    })
    expect(stock.dividendAtStart).toBeCloseTo(stock.value * 0.03)
    const first = result.result.years[0]
    expect(first.income.netDividends).toBeGreaterThan(0)
    expect(first.investments.classes.stockMarket.dividends).toBeCloseTo(stock.dividendAtStart)
    // Only the appreciation is applied to the capital that stays invested.
    const { closing, opening, withdrawal } = first.investments.classes.stockMarket
    expect(closing).toBeCloseTo((opening - withdrawal) * 1.05)
  })

  it('starts from the return of the scenario and lets retirement edit it independently', () => {
    const linked = plan({ retirementYear: 2036 }, { reference })
    expect(linked.classes.find(({ type }) => type === 'stockMarket').totalReturnPercent).toBe(7)
    const edited = plan(
      { retirementYear: 2036, dividendYieldPercent: { stockMarket: 1.5 } },
      { reference },
    )
    const stock = edited.classes.find(({ type }) => type === 'stockMarket')
    expect(stock.dividendYieldPercent).toBe(1.5)
    expect(stock.linked.dividendYield).toBe(false)
    expect(stock.capitalAppreciationPercent).toBeCloseTo(5.5)
  })

  it('warns when the dividend yield is above the total return', () => {
    const result = plan(
      { retirementYear: 2036, dividendYieldPercent: { stockMarket: 9 } },
      { reference },
    )
    expect(result.warnings.yieldAboveReturn).toBe(true)
  })
})

describe('Retirement plan: income sources', () => {
  const reference = {
    ...emptyReference,
    rentalSources: [
      { id: 'flat', name: 'Flat', annualAmount: 12_000, netGuaranteed: false },
      { id: 'garage', name: 'Garage', annualAmount: 3_000, netGuaranteed: false },
    ],
    unassignedDividends: [{ id: 'div', name: 'Loose', annualAmount: 1_000, netGuaranteed: false }],
    dividendSources: [],
  }
  const years = (result) => result.result.years

  it('lists every source of the model and keeps them independent', () => {
    const result = plan(
      {
        retirementYear: 2036,
        sourceOverrides: {
          flat: { enabled: false },
          garage: { endYear: 2037, amount: 5_000 },
        },
      },
      { reference },
    )
    expect(result.sources.map(({ id }) => id)).toEqual(['flat', 'garage', 'div'])
    expect(result.sources.find(({ id }) => id === 'flat').enabled).toBe(false)
    expect(
      years(result)
        .map((row) => row.income.rental)
        .slice(0, 3),
    ).toEqual([5_000 * 1.02 ** 10, 5_000 * 1.02 ** 11, 0])
    // The reference of the model is intact.
    expect(reference.rentalSources[1].annualAmount).toBe(3_000)
  })

  it('brings today’s amounts to the year of retirement with their own growth, once', () => {
    // Without the default interest yield of fixed income, only the manual dividend remains.
    const result = plan(
      { retirementYear: 2036, dividendYieldPercent: { fixedIncome: 0, stockMarket: 0 } },
      { reference },
    )
    expect(years(result)[0].income.rental).toBeCloseTo(15_000 * 1.02 ** 10)
    expect(years(result)[0].income.netDividends).toBeCloseTo(1_000 * 1.02 ** 10)
  })

  it('adds a pension that starts years after retirement', () => {
    const result = plan(
      {
        retirementYear: 2036,
        customSources: [
          {
            id: 'pension',
            enabled: true,
            type: 'pension',
            name: 'State pension',
            amount: 20_000,
            growthPercent: 2,
            startYear: 2043,
          },
        ],
      },
      { reference: emptyReference },
    )
    const pension = years(result).map((row) => row.income.pension)
    expect(pension.slice(0, 7)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(pension[7]).toBeCloseTo(20_000 * 1.02 ** 17)
  })

  it('reports that net amounts are not guaranteed for the sources read as entered', () => {
    expect(plan({ retirementYear: 2036 }, { reference }).warnings.netNotGuaranteed).toBe(true)
    expect(plan({ retirementYear: 2036 }).warnings.netNotGuaranteed).toBe(false)
  })
})

describe('Retirement plan: expenses and debts', () => {
  const mortgage = {
    id: 'mortgage',
    balance: 150_000,
    annualInterestRate: 3,
    monthlyPayment: 1_000,
  }

  const saving = { ...input.scenario, freedDebtPayments: 'save' }

  it('keeps the installments in the Cost of Life when the freed payments are spent', () => {
    // The default: the money of a repaid debt goes to other expenses, so expenses do not drop.
    const result = plan(
      { retirementYear: 2036, annualCost: 36_000 },
      { debtInputs: [mortgage], extra: { debts: [mortgage] } },
    )
    expect(result.debtPayments.every((value) => value === 0)).toBe(true)
    expect(result.recurringCost).toBe(36_000)
    const { years } = result.result
    expect(years[0].expenses.total).toBeCloseTo(36_000, 0)
    expect(years[29].expenses.total).toBeCloseTo(36_000 * 1.02 ** 29, 0)
  })

  it('separates the debt payments from the Cost of Life and ends them when they are saved', () => {
    const result = plan(
      { retirementYear: 2036, annualCost: 36_000 },
      {
        debtInputs: [mortgage],
        scenario: saving,
        extra: { debts: [mortgage], scenario: saving },
      },
    )
    const payments = result.debtPayments
    expect(payments.length).toBe(30)
    expect(payments[0]).toBeCloseTo(12_000, 0)
    // The mortgage ends inside the retirement and its payments are not indexed.
    expect(payments.at(-1)).toBe(0)
    const lastWithDebt = payments.findLastIndex((value) => value > 0)
    expect(lastWithDebt).toBeGreaterThanOrEqual(4)
    expect(lastWithDebt).toBeLessThan(29)
    expect(payments[1]).toBeCloseTo(12_000, 0)
    // A manual Cost of Life includes the contractual payments: they are not added on top of it.
    expect(result.recurringCost).toBeCloseTo(24_000, 0)
    expect(result.result.years[0].expenses.total).toBeCloseTo(36_000, 0)
    expect(result.result.years[29].expenses.total).toBeCloseTo(24_000 * 1.02 ** 29, 0)
  })

  it('does not take the extra payments of the accumulation into retirement', () => {
    const withExtra = {
      extra: {
        debts: [mortgage],
        scenario: { ...saving, allocation: { cash: 10, invest: 10, debt: 80 } },
      },
      debtInputs: [mortgage],
      scenario: saving,
    }
    const result = plan({ retirementYear: 2036, annualCost: 36_000 }, withExtra)
    // The extra payments repay the mortgage before 2036: nothing is left to pay.
    expect(result.debtPayments.every((value) => value === 0)).toBe(true)
    expect(result.recurringCost).toBe(36_000)
  })

  it('warns about debts it cannot reconcile or amortize', () => {
    const unmodeled = plan(
      { retirementYear: 2036 },
      { liabilities: { present: true, allModeled: false } },
    )
    expect(unmodeled.warnings.debtUnmodeled).toBe(true)
    const modeled = plan(
      { retirementYear: 2036, annualCost: 36_000 },
      { debtInputs: [mortgage], extra: { debts: [mortgage] } },
    )
    expect(modeled.warnings.debtUnreconciled).toBe(true)
    const reconciled = plan(
      { retirementYear: 2036, annualCost: 36_000 },
      {
        debtInputs: [mortgage],
        extra: { debts: [mortgage] },
        reference: { ...emptyReference, reconciledLiabilityIds: ['mortgage'] },
      },
    )
    expect(reconciled.warnings.debtUnreconciled).toBe(false)
  })

  it('tells an unconfigured Cost of Life apart from a confirmed zero', () => {
    const noCost = {
      extra: { simulatedMonthlyCost: 0 },
    }
    expect(plan({ retirementYear: 2036 }, noCost).warnings.costNotConfigured).toBe(true)
    const confirmed = plan({ retirementYear: 2036, annualCost: 0 }, noCost)
    expect(confirmed.warnings.costNotConfigured).toBe(false)
    expect(confirmed.result.summary.expensesAreZero).toBe(true)
  })
})

describe('Retirement state', () => {
  it('validates every assumption and keeps the previous one when invalid', () => {
    const next = normalizeRetirementState({
      years: 99,
      surplusDestination: 'moon',
      inflationPercent: 500,
      returnPercent: { stockMarket: 500, crypto: 9 },
      dividendYieldPercent: { stockMarket: -1, other: 2 },
    })
    expect(next).toMatchObject({
      years: 30,
      surplusDestination: 'cash',
      inflationPercent: null,
      returnPercent: { crypto: 9 },
      dividendYieldPercent: { other: 2 },
    })
  })

  it('merges class values and removes them with null', () => {
    const first = normalizeRetirementState({ returnPercent: { stockMarket: 6 } })
    const second = normalizeRetirementState({ returnPercent: { crypto: 12 } }, first)
    expect(second.returnPercent).toEqual({ stockMarket: 6, crypto: 12 })
    expect(
      normalizeRetirementState({ returnPercent: { stockMarket: null } }, second).returnPercent,
    ).toEqual({ crypto: 12 })
  })

  it('merges source overrides and custom sources', () => {
    const state = normalizeRetirementState({
      sourceOverrides: { flat: { enabled: false, amount: -3, endYear: 2050 } },
      customSources: [
        { id: 'x', type: 'pension', name: 'Pension', amount: 1_000 },
        { id: 'y', type: 'bonus', amount: 5 },
      ],
    })
    expect(state.sourceOverrides.flat).toEqual({ enabled: false, endYear: 2050 })
    expect(state.customSources).toHaveLength(1)
    expect(
      normalizeRetirementState({ sourceOverrides: { flat: null } }, state).sourceOverrides,
    ).toEqual({})
  })
})

// ---------------------------------------------------------------------------------------------
// Reading the Financial Model
// ---------------------------------------------------------------------------------------------

const MEMBERS = { m1: 'm1', m2: 'm2' }
function incomeItem(monthly, { shares = { m1: 1 }, ...extra } = {}) {
  return {
    itemName: extra.itemName || 'Item',
    total: monthly,
    memberValues: Object.fromEntries(
      Object.entries(shares).map(([id, share]) => [id, monthly * share]),
    ),
    disposablePercentage: 100,
    ...extra,
  }
}
function assetItem(total, shares = { m1: 1 }) {
  return {
    itemName: 'Asset',
    total,
    memberValues: Object.fromEntries(
      Object.entries(shares).map(([id, share]) => [id, total * share]),
    ),
  }
}
function financialYear({ dividends = {}, rentals = {}, other = {}, assets = {}, expenses = {} }) {
  const month = {
    income: {
      categories: {
        investments: { subcategories: { dividends: { items: dividends } } },
        rental: { subcategories: { rental: { items: rentals } } },
        salary: { subcategories: { salary: { items: other } } },
      },
    },
    assets: { categories: { investment: { subcategories: assets } } },
    expenses: { categories: { housing: { subcategories: { mortgage: { items: expenses } } } } },
  }
  return {
    months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [String(index + 1).padStart(2, '0'), month]),
    ),
  }
}
const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

describe('Reading the Financial Model for the retirement', () => {
  const year = deepFreeze(
    financialYear({
      assets: {
        brokerage: {
          items: { b1: assetItem(300_000), b2: assetItem(100_000, { m1: 0.5, m2: 0.5 }) },
        },
        bonds: { items: { f1: assetItem(100_000) } },
        crypto: { items: { c1: assetItem(20_000) } },
      },
      dividends: {
        d1: incomeItem(1_000, {
          itemName: 'Broker A',
          portfolioAssetId: 'b1',
          portfolioIncomeSync: true,
        }),
        d2: incomeItem(250, {
          itemName: 'Broker B',
          portfolioAssetId: 'b2',
          shares: { m1: 0.5, m2: 0.5 },
          disposablePercentage: 40,
        }),
        d3: incomeItem(100, { itemName: 'Bonds', portfolioAssetId: 'f1' }),
        d4: incomeItem(50, { itemName: 'Loose dividends' }),
      },
      rentals: {
        r1: incomeItem(800, { itemName: 'Flat', propertyAssetId: 'p1' }),
        r2: incomeItem(500, {
          itemName: 'Studio',
          propertyAssetId: 'p2',
          shares: { m1: 0.25, m2: 0.75 },
        }),
      },
      other: { s1: incomeItem(4_000, { itemName: 'Salary' }) },
      expenses: { e1: { itemName: 'Mortgage payment', total: 900, liabilityId: 'loan-1' } },
    }),
  )
  const balances = { stockMarket: 400_000, fixedIncome: 100_000, crypto: 20_000, other: 0 }
  const read = (memberId = 'all') =>
    buildRetirementReference({
      financialYear: year,
      month: '12',
      memberId,
      startingBalances: balances,
    })

  it('weights the yield of a class by the value of its portfolios, not by averaging yields', () => {
    const reference = read()
    // Broker A pays 12 000 on 300 000 (4 %), broker B 3 000 on 100 000 (3 %): 15 000 / 400 000.
    expect(reference.dividendYieldPercent.stockMarket).toBeCloseTo(3.75)
    expect(reference.dividendYieldPercent.fixedIncome).toBeCloseTo(1.2)
    expect(reference.dividendYieldPercent.crypto).toBeNull()
  })

  it('keeps every dividend and rental source apart and leaves out salaries', () => {
    const reference = read()
    expect(reference.dividendSources.map(({ id }) => id).sort()).toEqual(['d1', 'd2', 'd3', 'd4'])
    expect(reference.rentalSources.map(({ id, annualAmount }) => [id, annualAmount])).toEqual([
      ['r1', 9_600],
      ['r2', 6_000],
    ])
    expect(reference.dividendSources.find(({ id }) => id === 'd1').netGuaranteed).toBe(true)
    expect(reference.dividendSources.find(({ id }) => id === 'd3').netGuaranteed).toBe(false)
  })

  it('leaves the dividends without a portfolio as income not tied to capital', () => {
    const reference = read()
    expect(reference.unassignedDividends.map(({ id }) => id)).toEqual(['d4'])
    expect(reference.currentDividends).toBeCloseTo(12_000 + 3_000 + 1_200)
  })

  it('respects ownership and member scope', () => {
    const m2 = buildRetirementReference({
      financialYear: year,
      month: '12',
      memberId: 'm2',
      startingBalances: { stockMarket: 50_000 },
    })
    // m2 owns half of Broker B and its dividends only.
    expect(m2.dividendSources.map(({ id }) => id)).toEqual(['d2'])
    expect(m2.dividendYieldPercent.stockMarket).toBeCloseTo((1_500 / 50_000) * 100)
    expect(m2.rentalSources.map(({ id, annualAmount }) => [id, annualAmount])).toEqual([
      ['r2', 4_500],
    ])
  })

  it('reads the debts whose payment is recorded as an expense, without changing the model', () => {
    expect(read().reconciledLiabilityIds).toEqual(['loan-1'])
    // `year` is deeply frozen: any write would have thrown.
    expect(Object.isFrozen(year.months['12'])).toBe(true)
  })
})

describe('Retirement plan with the Financial Model', () => {
  it('runs from several portfolios, dividends and rentals at once', () => {
    const year = financialYear({
      assets: {
        brokerage: { items: { b1: assetItem(150_000), b2: assetItem(50_000) } },
        bonds: { items: { f1: assetItem(50_000) } },
      },
      dividends: {
        d1: incomeItem(500, { portfolioAssetId: 'b1', portfolioIncomeSync: true }),
        d2: incomeItem(100, { portfolioAssetId: 'b2' }),
      },
      rentals: { r1: incomeItem(600), r2: incomeItem(400) },
    })
    const reference = buildRetirementReference({
      financialYear: year,
      month: '12',
      startingBalances: { stockMarket: 200_000, fixedIncome: 50_000 },
    })
    const result = plan({ retirementYear: 2036 }, { reference })
    expect(result.sources.filter(({ type }) => type === 'rental')).toHaveLength(2)
    const first = result.result.years[0]
    expect(first.income.rental).toBeCloseTo((7_200 + 4_800) * 1.02 ** 10)
    expect(first.income.netDividends).toBeGreaterThan(0)
    expect(first.income.sources.map(({ id }) => id)).toEqual(['r1', 'r2'])
  })
})

describe('Retirement plan: today as a reference for the first year', () => {
  it('reports the Cost of Life and the income of today, below their projection to retirement', () => {
    const result = plan({ retirementYear: 2036 })
    expect(result.today.annualCost).toBeCloseTo(pointAt(0).inflationAdjustedAnnualCost)
    expect(result.today.annualCost).toBeLessThan(result.effective.annualCost)
    expect(result.today.income).toBeGreaterThanOrEqual(0)
    const first = result.result.years[0]
    // Today's money is the first year's nominal figure over the accumulated inflation.
    expect(first.expenses.costOfLife + first.expenses.debtPayments).toBeGreaterThan(0)
  })
})

describe('Retirement plan: Cost of Life against today', () => {
  const loan = { id: 'loan', balance: 20_000, annualInterestRate: 0, monthlyPayment: 500 }
  const saving = { ...input.scenario, freedDebtPayments: 'save' }
  const withLoan = (scenario) => ({
    debtInputs: [loan],
    extra: { debts: [loan], scenario: { ...scenario, horizonYears: 10 } },
  })

  it('keeps the inflated cost of today when no debt is repaid before retirement', () => {
    const result = plan({ retirementYear: 2036 })
    expect(result.today.repaidDebtPayments).toBe(0)
    expect(result.effective.annualCost).toBeCloseTo(result.today.inflatedAnnualCost, 0)
  })

  it('removes the payments of the debts repaid before retirement, once, from the inflated cost', () => {
    const result = plan({ retirementYear: 2036 }, withLoan(saving))
    // The loan is repaid in 40 months: the freed installments no longer count as Cost of Life.
    expect(result.today.repaidDebtPayments).toBeGreaterThan(0)
    expect(result.today.inflatedAnnualCost - result.effective.annualCost).toBeCloseTo(
      result.today.repaidDebtPayments,
      0,
    )
    expect(result.effective.annualCost).toBeLessThan(result.today.inflatedAnnualCost)
  })
})

describe('Retirement plan: tax on dividends', () => {
  it('splits the total on the gross yield and starts from the net dividends', () => {
    const scenario = {
      ...input.scenario,
      returnSources: { stockMarket: 'model' },
      dividendTaxPercent: { stockMarket: 20 },
    }
    const reference = { ...emptyReference, dividendYieldPercent: { stockMarket: 2.4 } }
    const result = plan({ retirementYear: 2036 }, { scenario, reference })
    const row = result.classes.find(({ type }) => type === 'stockMarket')
    expect(row.dividendYieldPercent).toBeCloseTo(3)
    expect(row.taxPercent).toBe(20)
    expect(row.netDividendYieldPercent).toBeCloseTo(2.4)
    expect(row.capitalAppreciationPercent).toBeCloseTo(row.totalReturnPercent - 3)
    expect(row.dividendAtStart).toBeCloseTo(row.value * 0.024)
    expect(result.result.years[0].income.portfolioDividends).toBeCloseTo(
      result.classes.reduce((sum, { dividendAtStart }) => sum + dividendAtStart, 0),
    )
  })

  it('grosses up the net yield of the model with the tax', () => {
    const reference = { ...emptyReference, dividendYieldPercent: { stockMarket: 2.4 } }
    const taxed = plan(
      { retirementYear: 2036 },
      {
        reference,
        scenario: {
          ...input.scenario,
          returnSources: { stockMarket: 'model' },
          dividendTaxPercent: { stockMarket: 20 },
        },
      },
    )
    const row = taxed.classes.find(({ type }) => type === 'stockMarket')
    expect(row.dividendYieldPercent).toBeCloseTo(3)
    expect(row.netDividendYieldPercent).toBeCloseTo(2.4)
  })
})

describe('Retirement plan: dividend growth', () => {
  const stockOf = (result) => result.classes.find(({ type }) => type === 'stockMarket')

  it('links the dividend growth to the capital appreciation by default', () => {
    const row = stockOf(plan({ retirementYear: 2036 }))
    expect(row.linked.dividendGrowth).toBe(true)
    expect(row.dividendGrowthPercent).toBeCloseTo(row.capitalAppreciationPercent)
    expect(row.reference.dividendGrowthPercent).toBeCloseTo(row.capitalAppreciationPercent)
    expect(row.finalDividendYieldPercent).toBeCloseTo(row.dividendYieldPercent, 6)
  })

  it('takes a manual growth apart from the appreciation and moves the final yield', () => {
    const reference = { ...emptyReference, dividendYieldPercent: { stockMarket: 2 } }
    const result = plan(
      { retirementYear: 2036, dividendGrowthPercent: { stockMarket: 0 } },
      { reference },
    )
    const row = stockOf(result)
    expect(row.linked.dividendGrowth).toBe(false)
    expect(row.dividendGrowthPercent).toBe(0)
    expect(row.capitalAppreciationPercent).toBeGreaterThan(0)
    // The capital grows and the dividend does not: the yield over the value falls.
    expect(row.finalDividendYieldPercent).toBeLessThan(row.dividendYieldPercent)
    expect(result.result.inputs.classes.stockMarket.dividendGrowthPercent).toBe(0)
  })

  it('follows the appreciation again once the growth is linked', () => {
    const manual = { ...DEFAULT_RETIREMENT_STATE, dividendGrowthPercent: { stockMarket: 1 } }
    const reset = normalizeRetirementState({ dividendGrowthPercent: { stockMarket: null } }, manual)
    expect(reset.dividendGrowthPercent.stockMarket).toBeUndefined()
    // An invalid value goes back to linked, like the other class assumptions.
    expect(
      normalizeRetirementState({ dividendGrowthPercent: { stockMarket: 500 } }, manual)
        .dividendGrowthPercent.stockMarket,
    ).toBeUndefined()
  })
})

describe('Retirement plan: cost basis, tax and withdrawal rate', () => {
  const classOf = (result, type) => result.classes.find((entry) => entry.type === type)

  it('proposes the illustrative defaults and flags them as linked', () => {
    const result = plan({ retirementYear: 2036 })
    expect(result.taxes).toMatchObject({
      capitalGainsTaxPercent: 25,
      targetWithdrawalRatePercent: 4,
      currentGainLinked: true,
    })
    // Today's gain is estimated by class and shown as one figure weighted by what is held.
    expect(result.taxes.currentGainPercent).toBeGreaterThan(5)
    expect(result.taxes.currentGainPercent).toBeLessThanOrEqual(60)
    expect(result.taxes.currentGainPercent).toBeCloseTo(result.taxes.estimatedGainPercent)
    expect(result.result.inputs.capitalGainsTaxPercent).toBe(25)
    expect(result.result.inputs.targetWithdrawalRatePercent).toBe(4)
  })

  it('projects the basis: the estimated basis of today plus what is contributed, never grown', () => {
    const result = plan({ retirementYear: 2036 })
    const start = pointAt(0)
    const point = pointAt(120)
    const stock = classOf(result, 'stockMarket')
    const expected =
      start.investmentBalances.stockMarket * 0.6 + point.investmentContributedBalances.stockMarket
    expect(stock.costBasis).toBeCloseTo(expected, 0)
    // Market growth is not in the basis, so the gain at retirement is above the 40 % of today.
    expect(stock.gainPercent).toBeGreaterThan(40)
    expect(stock.costBasis).toBeLessThan(stock.value)
    expect(stock.gainLinked).toBe(true)
  })

  it("estimates today's gain by class and lets one figure replace all of them", () => {
    const base = plan({ retirementYear: 2036 })
    const start = pointAt(0)
    const basis = (result, type) => classOf(result, type).costBasis
    const point = pointAt(120)
    for (const [type, gain] of [
      ['stockMarket', 40],
      ['fixedIncome', 5],
    ]) {
      expect(basis(base, type)).toBeCloseTo(
        start.investmentBalances[type] * (1 - gain / 100) +
          point.investmentContributedBalances[type],
        0,
      )
    }
    const flat = plan({ retirementYear: 2036, currentGainPercent: 50 })
    expect(basis(flat, 'fixedIncome')).toBeCloseTo(
      start.investmentBalances.fixedIncome * 0.5 + point.investmentContributedBalances.fixedIncome,
      0,
    )
    expect(flat.taxes.estimatedGainPercent).toBeCloseTo(base.taxes.estimatedGainPercent)
  })

  it('changes the estimate of today and the basis of one class, keeping gain % and basis in sync', () => {
    const zero = plan({ retirementYear: 2036, currentGainPercent: 0 })
    expect(zero.taxes.currentGainLinked).toBe(false)
    const base = plan({ retirementYear: 2036 })
    expect(classOf(zero, 'stockMarket').costBasis).toBeGreaterThan(
      classOf(base, 'stockMarket').costBasis,
    )
    const manual = plan({ retirementYear: 2036, gainPercent: { stockMarket: 30 } })
    const stock = classOf(manual, 'stockMarket')
    expect(stock.gainLinked).toBe(false)
    expect(stock.costBasis).toBeCloseTo(stock.value * 0.7)
    expect(classOf(manual, 'fixedIncome').gainLinked).toBe(true)
    expect(manual.result.inputs.classes.stockMarket.costBasis).toBeCloseTo(stock.value * 0.7)
  })

  it('admits an unrealized loss', () => {
    const loss = plan({ retirementYear: 2036, gainPercent: { stockMarket: -20 } })
    const stock = classOf(loss, 'stockMarket')
    expect(stock.costBasis).toBeCloseTo(stock.value * 1.2)
    expect(loss.result.years[0].investments.classes.stockMarket.capitalGainsTax).toBe(0)
  })

  it('keeps each class gain proportion for a manual portfolio', () => {
    const linked = plan({ retirementYear: 2036 })
    const manual = plan({ retirementYear: 2036, startingPortfolio: 500_000 })
    expect(classOf(manual, 'stockMarket').gainPercent).toBeCloseTo(
      classOf(linked, 'stockMarket').gainPercent,
    )
    expect(classOf(manual, 'stockMarket').costBasis).toBeCloseTo(
      classOf(manual, 'stockMarket').value * (1 - classOf(linked, 'stockMarket').gainPercent / 100),
    )
  })

  it('taxes the sales with the chosen rate and lets 0 % or a 0 % target change the policy', () => {
    const taxed = plan({ retirementYear: 2036, annualCost: 60_000 })
    const free = plan({ retirementYear: 2036, annualCost: 60_000, capitalGainsTaxPercent: 0 })
    const first = (result) => result.result.years[0]
    expect(first(taxed).investments.capitalGainsTax).toBeGreaterThan(0)
    expect(first(free).investments.capitalGainsTax).toBe(0)
    expect(first(taxed).investments.netWithdrawals).toBeLessThan(
      first(free).investments.netWithdrawals,
    )
    const cashFirst = plan({
      retirementYear: 2036,
      annualCost: 20_000,
      targetWithdrawalRatePercent: 0,
    })
    expect(first(cashFirst).cash.used).toBeGreaterThan(0)
    expect(first(cashFirst).investments.withdrawals).toBe(0)
  })

  it('normalizes the new assumptions', () => {
    const state = normalizeRetirementState({
      targetWithdrawalRatePercent: 11,
      capitalGainsTaxPercent: 130,
      currentGainPercent: -500,
      gainPercent: { stockMarket: 40, crypto: 400 },
    })
    expect(state.targetWithdrawalRatePercent).toBe(4)
    expect(state.capitalGainsTaxPercent).toBe(25)
    expect(state.currentGainPercent).toBeNull()
    expect(state.gainPercent).toEqual({ stockMarket: 40 })
    const cleared = normalizeRetirementState({ gainPercent: { stockMarket: null } }, state)
    expect(cleared.gainPercent).toEqual({})
  })
})

describe('Retirement plan: default yield', () => {
  it('starts without income in the default total return: all of it is appreciation', () => {
    const result = plan({ retirementYear: 2036 }, { reference: emptyReference })
    for (const type of ['stockMarket', 'fixedIncome', 'crypto']) {
      const row = result.classes.find((entry) => entry.type === type)
      expect(row.dividendYieldPercent).toBe(0)
      expect(row.capitalAppreciationPercent).toBeCloseTo(row.totalReturnPercent)
    }
  })
})
