import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RETIREMENT_STATE,
  buildRetirementPlan,
  moneyAtLeast,
  normalizeRetirementState,
  retirementMonteCarloOptions,
  yearAtLeast,
} from '../../../src/domain/financial/retirement-plan.js'
import { financialAsOfDate } from '../../../src/domain/financial/as-of-date.js'
import { DEMO_WORKSPACE_ID } from '../../../functions/shared/workspaces/demo.js'
import { buildRetirementReference } from '../../../src/domain/financial/retirement-reference.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import { simulateRetirementMonteCarlo } from '../../../functions/shared/plan/retirement-monte-carlo.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'

const opening = {
  ordinaryIncome: 5_000,
  costOfLife: 3_000,
  cash: 40_000,
  balances: {
    stockMarket: 200_000,
    fixedIncome: 50_000,
    realEstate: 100_000,
    businessEquity: 50_000,
  },
}
const scenario = {
  allocation: { cash: 20, invest: 80, debt: 0 },
  investmentMix: { stockMarket: { allocation: 100 } },
  assumptions: {
    fixedIncome: { appreciationPercent: 2 },
    realEstate: { appreciationPercent: 4 },
    cash: { grossYieldPercent: 2 },
  },
  inflationAnnualPercent: 2,
  horizonYears: 10,
}
const saving = { ...scenario, freedDebtPayments: 'save' }

const emptyReference = {
  rentalSources: [],
  pensionSources: [],
  unlinkedIncome: [],
}

/** `yields` are the net yields the model links to each class (without tax, to keep them readable). */
const project = (options = {}, months = 0) => {
  const base = { ...scenario, ...options.scenario }
  const full = { ...base, horizonYears: Math.max(base.horizonYears, Math.ceil(months / 12)) }
  const linked = Object.fromEntries(
    Object.entries(options.yields || {}).map(([type, netYieldPercent]) => [
      type,
      { netYieldPercent, taxPercent: options.taxPercent ?? 0 },
    ]),
  )
  const assumptions = resolveStrategyAssumptions({ scenario: full, linked })
  return {
    assumptions,
    scenario: base,
    run: projectStrategy({
      opening: { ...opening, ...options.opening },
      scenario: full,
      assumptions,
    }),
  }
}

function plan(state = {}, options = {}) {
  const { asOfDate = '2026-01-01', reference = emptyReference } = options
  const base = project(options)
  return buildRetirementPlan({
    state: { ...DEFAULT_RETIREMENT_STATE, ...state },
    asOfDate,
    scenario: base.scenario,
    assumptions: base.assumptions,
    debts: options.opening?.debts,
    reference,
    projectionUntil: (months) => project(options, months).run,
  })
}
const pointAt = (month, options = {}) => project(options, month).run.monthlyPoints[month]

describe('Retirement plan: linked values', () => {
  it('splits the projection into financial investments, cash and what is left out', () => {
    const result = plan({ retirementYear: 2036 })
    const point = pointAt(120)
    expect(result.status).toBe('ready')
    expect(result.month).toBe(120)
    const financial = point.balances.stockMarket + point.balances.fixedIncome
    expect(result.effective.investmentPortfolio).toBeCloseTo(financial, 1)
    expect(result.effective.cash).toBeCloseTo(point.cash, 1)
    expect(result.effective.annualCost).toBeCloseTo(point.costOfLife * 12, 2)
    expect(result.excluded.realEstate).toBe(point.balances.realEstate)
    // The cash and the property are not in the portfolio the engine sells.
    expect(result.result.years[0].investments.opening).toBeCloseTo(financial, 1)
    expect(result.result.years[0].cash.opening).toBeCloseTo(point.cash, 1)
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
    expect(plan({})).toMatchObject({ year: 2036, yearSource: 'horizon' })
    // It follows the horizon of the scenario while it is linked, and a manual year is respected.
    expect(plan({}, { scenario: { horizonYears: 15 } }).year).toBe(2041)
    expect(plan({ retirementYear: 2038 }, { scenario: { horizonYears: 15 } })).toMatchObject({
      year: 2038,
      yearSource: 'manual',
    })
    expect(plan({ retirementYear: 2020 })).toMatchObject({
      status: 'unavailable',
      reason: 'yearTooEarly',
    })
  })

  it('reports a saved year that is no longer valid without replacing it', () => {
    // Saved while it was valid; the current year now.
    const state = normalizeRetirementState({ retirementYear: 2026 })
    expect(state.retirementYear).toBe(2026)
    expect(plan(state)).toEqual({
      status: 'unavailable',
      reason: 'yearTooEarly',
      year: 2026,
      yearSource: 'manual',
      minimumYear: 2027,
    })
    expect(plan({ retirementYear: 2027 })).toMatchObject({ status: 'ready', minimumYear: 2027 })
  })

  it('counts the first year from the frozen date of the demo', () => {
    const asOfDate = financialAsOfDate(DEMO_WORKSPACE_ID, Date.UTC(2031, 5, 1))
    expect(plan({ retirementYear: 2026 }, { asOfDate }).reason).toBe('yearTooEarly')
    expect(plan({ retirementYear: 2027 }, { asOfDate })).toMatchObject({
      status: 'ready',
      month: 1,
    })
  })

  it('rejects an earlier year while it is typed', () => {
    const parse = yearAtLeast(2027)
    expect(['2026', '', null, '2027.5'].map(parse)).toEqual([null, null, null, null])
    expect(parse('2027')).toBe(2027)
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
    expect(manual.result.years[0].investments.opening).toBeCloseTo(1_000_000)
    // The cash is independent: changing the portfolio does not move it.
    expect(manual.result.years[0].cash.opening).toBeCloseTo(linked.effective.cash)
  })

  it('keeps a manual cash reserve and a manual Cost of Life', () => {
    const result = plan({ retirementYear: 2036, startingCash: 5_000, annualCost: 24_000 })
    expect(result.linked).toMatchObject({ startingCash: false, annualCost: false })
    expect(result.result.years[0].cash.opening).toBe(5_000)
    expect(result.result.years[0].expenses.total).toBe(24_000)
  })

  it('can restore the linked values', () => {
    const state = normalizeRetirementState({ startingPortfolio: 5 })
    const back = normalizeRetirementState({ startingPortfolio: null }, state)
    expect(back.startingPortfolio).toBeNull()
  })
})

describe('Retirement plan: dividends and return model', () => {
  // The stock market pays 3% of dividends, so its estimated 7% is 4% of appreciation.
  const yields = { stockMarket: 3 }

  it('splits the total return into dividends and capital appreciation', () => {
    const result = plan({ retirementYear: 2036, returnPercent: { stockMarket: 8 } }, { yields })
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
    const linked = plan({ retirementYear: 2036 }, { yields })
    expect(linked.classes.find(({ type }) => type === 'stockMarket').totalReturnPercent).toBe(7)
    const edited = plan(
      { retirementYear: 2036, dividendYieldPercent: { stockMarket: 1.5 } },
      { yields },
    )
    const stock = edited.classes.find(({ type }) => type === 'stockMarket')
    expect(stock.dividendYieldPercent).toBe(1.5)
    expect(stock.linked.dividendYield).toBe(false)
    expect(stock.capitalAppreciationPercent).toBeCloseTo(5.5)
  })

  it('warns when the dividend yield is above the total return', () => {
    const result = plan(
      { retirementYear: 2036, dividendYieldPercent: { stockMarket: 9 } },
      { yields },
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
    pensionSources: [
      { id: 'widow', name: 'Widow pension', annualAmount: 6_000, netGuaranteed: false },
    ],
    unlinkedIncome: [
      {
        id: 'div',
        subcategoryId: 'dividends',
        name: 'Loose',
        annualAmount: 1_000,
        netGuaranteed: false,
      },
    ],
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
    expect(result.sources.map(({ id }) => id)).toEqual(['flat', 'garage', 'widow', 'div'])
    expect(result.sources.find(({ id }) => id === 'flat').enabled).toBe(false)
    expect(
      years(result)
        .map((row) => row.income.rental)
        .slice(0, 3),
    ).toEqual([expect.closeTo(5_000 * 1.02 ** 10, 4), expect.closeTo(5_000 * 1.02 ** 11, 4), 0])
    // The reference of the model is intact.
    expect(reference.rentalSources[1].annualAmount).toBe(3_000)
  })

  it('continues the rents and the registered pensions from their projected amount', () => {
    const [first, second] = years(plan({ retirementYear: 2036 }, { reference }))
    expect(first.income.rental).toBeCloseTo(15_000 * 1.02 ** 10)
    expect(first.income.pension).toBeCloseTo(6_000 * 1.02 ** 10)
    expect(second.income.pension).toBeCloseTo(6_000 * 1.02 ** 11)
  })

  it('keeps the growth of ordinary income until retirement when retirement inflation changes', () => {
    const [first, second] = years(
      plan({ retirementYear: 2036, inflationPercent: 5 }, { reference }),
    )
    expect(first.income.rental).toBeCloseTo(15_000 * 1.02 ** 10)
    expect(second.income.rental).toBeCloseTo(15_000 * 1.02 ** 10 * 1.05)
  })

  it('inherits the growth of ordinary income the user set in the scenario', () => {
    const result = plan(
      { retirementYear: 2036 },
      { reference, scenario: { ordinaryIncomeGrowthPercent: 3 } },
    )
    expect(years(result)[1].income.rental).toBeCloseTo(15_000 * 1.03 ** 11)
  })

  it('lets a registered pension be turned off', () => {
    const result = plan(
      { retirementYear: 2036, sourceOverrides: { widow: { enabled: false } } },
      { reference },
    )
    expect(years(result)[0].income.pension).toBe(0)
  })

  it('keeps investment income without an asset constant', () => {
    const result = plan({ retirementYear: 2036 }, { reference })
    expect(years(result)[0].income.netDividends).toBe(1_000)
    expect(years(result)[29].income.netDividends).toBe(1_000)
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

  it('grows the income the user adds by months until retirement, like the one of the model', () => {
    const custom = { id: 'own', enabled: true, type: 'pension', amount: 12_000, growthPercent: 2 }
    const result = plan(
      { retirementYear: 2027, customSources: [custom] },
      {
        asOfDate: '2026-12-26',
        reference: { ...emptyReference, pensionSources: [{ id: 'model', annualAmount: 12_000 }] },
      },
    )
    const [first, second] = years(result).map(({ income }) =>
      Object.fromEntries(income.sources.map(({ id, amount }) => [id, amount])),
    )
    expect(first.own).toBeCloseTo(12_000 * 1.02 ** (1 / 12))
    expect(first.own).toBeCloseTo(first.model)
    expect(second.own).toBeCloseTo(first.own * 1.02)
  })
})

describe('Retirement plan: expenses and debts', () => {
  const mortgage = {
    id: 'mortgage',
    balance: 150_000,
    annualInterestRate: 3,
    monthlyPayment: 1_000,
    linkedPayment: 1_000,
  }
  const debts = [mortgage]
  const retire = { retirementYear: 2036 }

  it('starts from the projected cost: inflated living expenses plus the nominal installments', () => {
    const result = plan(retire, { opening: { debts } })
    expect(result.recurringCost).toBeCloseTo(2_000 * 12 * 1.02 ** 10, 0)
    expect(result.debtPayments[0]).toBe(12_000)
    expect(result.effective.annualCost).toBeCloseTo(result.recurringCost + 12_000, 1)
    expect(result.result.years[0].expenses.total).toBeCloseTo(result.effective.annualCost, 1)
  })

  it('ends the payments with the debt when they are saved, without indexing them', () => {
    const { debtPayments, recurringCost, result } = plan(retire, {
      opening: { debts },
      scenario: saving,
    })
    const last = debtPayments.findLastIndex((value) => value > 0)
    expect(debtPayments.slice(0, last)).toEqual(Array.from({ length: last }, () => 12_000))
    expect(debtPayments[last]).toBeLessThan(12_000)
    expect(result.years[29].expenses.total).toBeCloseTo(recurringCost * 1.02 ** 29, 0)
  })

  it('keeps spending the installment of a repaid debt, which then grows with inflation', () => {
    const spent = plan(retire, { opening: { debts } }).debtPayments
    const saved = plan(retire, { opening: { debts }, scenario: saving }).debtPayments
    const last = saved.findLastIndex((value) => value > 0)
    expect(spent[last]).toBeGreaterThanOrEqual(12_000)
    expect(spent[last + 1]).toBeGreaterThan(12_000)
    expect(spent[last + 2] / spent[last + 1]).toBeCloseTo(1.02, 6)
  })

  it('does not take the extra payments of the accumulation into retirement', () => {
    const result = plan(retire, {
      opening: { debts },
      scenario: { ...saving, allocation: { cash: 10, invest: 10, debt: 80 } },
    })
    // The extra payments repay the mortgage before 2036: nothing is left to pay.
    expect(result.debtPayments.every((value) => value === 0)).toBe(true)
  })

  it('takes the installments out of a manual Cost of Life, which includes them', () => {
    const result = plan({ ...retire, annualCost: 36_000 }, { opening: { debts } })
    expect(result.recurringCost).toBe(24_000)
    expect(result.result.years[0].expenses.total).toBe(36_000)
  })

  it('leaves an installment without a linked expense in the Cost of Life', () => {
    const result = plan(retire, {
      opening: { debts: [{ ...mortgage, linkedPayment: 0 }] },
    })
    expect(result.debtPayments.every((value) => value === 0)).toBe(true)
    expect(result.recurringCost).toBeCloseTo(3_000 * 12 * 1.02 ** 10, 0)
  })

  it('runs on a confirmed Cost of Life of zero', () => {
    const confirmed = plan({ retirementYear: 2036, annualCost: 0 }, { opening: { costOfLife: 0 } })
    expect(confirmed.result.years.every(({ expenses }) => expenses.total === 0)).toBe(true)
  })

  it('does not run on a Cost of Life below the installments, and never raises it', () => {
    const low = plan({ ...retire, annualCost: 6_000 }, { opening: { debts } })
    expect(low).toMatchObject({
      status: 'unavailable',
      reason: 'costBelowDebtPayments',
      minimumAnnualCost: 12_000,
    })
    const minimum = plan({ ...retire, annualCost: 12_000 }, { opening: { debts } })
    expect(minimum.status).toBe('ready')
    expect(minimum.recurringCost).toBe(0)
    expect(minimum.result.years[0].expenses.total).toBe(12_000)
  })

  it('moves the minimum with the retirement year, so a saved amount can stop being valid', () => {
    const options = { opening: { debts }, scenario: saving }
    const repaid = plan({ retirementYear: 2065, annualCost: 6_000 }, options)
    expect(repaid).toMatchObject({ status: 'ready', minimumAnnualCost: 0 })
    expect(plan({ ...retire, annualCost: 6_000 }, options).reason).toBe('costBelowDebtPayments')
  })

  it('rejects a lower amount while editing', () => {
    const parse = moneyAtLeast(12_000)
    expect([parse('12000'), parse('11999.99'), parse(''), parse('-1')]).toEqual([
      12_000,
      null,
      null,
      null,
    ])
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
const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

describe('Reading the Financial Model for the retirement', () => {
  const month = {
    income: {
      categories: {
        rental: {
          subcategories: {
            rental: {
              items: {
                r1: incomeItem(800, { itemName: 'Flat' }),
                r2: incomeItem(500, { itemName: 'Studio', shares: { m1: 0.25, m2: 0.75 } }),
              },
            },
          },
        },
        pensions_benefits: {
          subcategories: {
            pension: { items: { p1: incomeItem(600, { itemName: 'Pension' }) } },
            benefits: { items: { b1: incomeItem(200) } },
          },
        },
        employment: { subcategories: { salary: { items: { s1: incomeItem(4_000) } } } },
      },
    },
  }
  const financialYear = deepFreeze({
    months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [String(index + 1).padStart(2, '0'), month]),
    ),
  })
  const amounts = (sources) => sources.map(({ id, annualAmount }) => [id, annualAmount])

  it('continues rents and pensions, and leaves out salaries and benefits', () => {
    const reference = buildRetirementReference({ financialYear })
    expect(amounts(reference.rentalSources)).toEqual([
      ['r1', 9_600],
      ['r2', 6_000],
    ])
    expect(amounts(reference.pensionSources)).toEqual([['p1', 7_200]])
  })

  it('respects the member scope', () => {
    const reference = buildRetirementReference({ financialYear, memberId: 'm2' })
    expect(amounts(reference.rentalSources)).toEqual([['r2', 4_500]])
    expect(reference.pensionSources).toEqual([])
  })
})

describe('Retirement plan: from the accumulation', () => {
  const yields = { stockMarket: 3, fixedIncome: 2 }

  it('starts with the income of the balances it receives, neither lost nor counted twice', () => {
    const result = plan({ retirementYear: 2036 }, { yields })
    const point = pointAt(120, { yields })
    const next = pointAt(121, { yields })
    const first = result.result.years[0]
    expect(first.income.portfolioDividends).toBeCloseTo(
      point.balances.stockMarket * 0.03 + point.balances.fixedIncome * 0.02,
      1,
    )
    // The first month after retirement would have paid a twelfth of it.
    expect(next.flow.investmentIncome * 12).toBeCloseTo(first.income.portfolioDividends, 0)
  })

  it('brings the reinvested income in the balance and frees all of it in retirement', () => {
    const reinvesting = (reinvestmentPercent) => ({
      yields,
      scenario: { assumptions: { ...scenario.assumptions, stockMarket: { reinvestmentPercent } } },
    })
    const none = plan({ retirementYear: 2036 }, reinvesting(0))
    const all = plan({ retirementYear: 2036 }, reinvesting(100))
    const stock = (result) => result.classes.find(({ type }) => type === 'stockMarket')
    for (const result of [none, all]) {
      expect(stock(result).dividendAtStart).toBeCloseTo(stock(result).value * 0.03, 4)
    }
  })

  it('has no jump in wealth, cash or cost at the retirement date', () => {
    const point = pointAt(120)
    const [first] = plan({ retirementYear: 2036 }).result.years
    expect(first.investments.opening).toBeCloseTo(
      point.balances.stockMarket + point.balances.fixedIncome,
      1,
    )
    expect(first.cash.opening).toBe(point.cash)
    expect(first.expenses.total).toBeCloseTo(point.costOfLife * 12, 1)
  })

  describe('without enough savings to get there', () => {
    // Without income growth, the savings end before 2036.
    const tight = {
      opening: { ordinaryIncome: 3_300 },
      scenario: { ordinaryIncomeGrowthPercent: 0 },
    }

    it('does not present a starting point, and says when and by how much it falls short', () => {
      const result = plan({ retirementYear: 2036 }, tight)
      expect(result).toMatchObject({ status: 'unavailable', reason: 'notViable' })
      expect(result.accumulation.deficitYear).toBe(2030)
      expect(result.accumulation.deficit).toBeGreaterThan(0)
      expect(result).not.toHaveProperty('result')
    })

    it('still works for a date before the deficit', () => {
      expect(plan({ retirementYear: 2028 }, tight).status).toBe('ready')
      const deficitToday = { opening: { ordinaryIncome: 1_000 } }
      expect(plan({ retirementYear: 2027 }, deficitToday).reason).toBe('notViable')
    })

    it('needs the portfolio, the cash and the cost to run on manual values', () => {
      const manual = { retirementYear: 2036, startingPortfolio: 500_000, startingCash: 10_000 }
      expect(plan(manual, tight).status).toBe('unavailable')
      const result = plan({ ...manual, annualCost: 30_000 }, tight)
      expect(result.status).toBe('ready')
      expect(result.warnings.accumulationNotViable).toBe(true)
      expect(result.result.years[0].investments.opening).toBeCloseTo(500_000)
      expect(result.result.years[0].expenses.total).toBe(30_000)
    })
  })
})

describe('Retirement plan: today as a reference for the first year', () => {
  it('reports the Cost of Life and the income of today, below their projection to retirement', () => {
    const result = plan({ retirementYear: 2036 })
    expect(result.today.annualCost).toBeCloseTo(pointAt(0).costOfLife * 12)
    expect(result.today.annualCost).toBeLessThan(result.effective.annualCost)
    // Nothing pays dividends here: today's income is the 2% interest of the cash.
    expect(result.today.income).toBeCloseTo(40_000 * 0.02)
    const first = result.result.years[0]
    // Today's money is the first year's nominal figure over the accumulated inflation.
    expect(first.expenses.costOfLife + first.expenses.debtPayments).toBeGreaterThan(0)
  })
})

describe('Retirement plan: Cost of Life against today', () => {
  const loan = {
    id: 'loan',
    balance: 20_000,
    annualInterestRate: 0,
    monthlyPayment: 500,
    linkedPayment: 500,
  }

  it('keeps the inflated cost of today when no debt is repaid before retirement', () => {
    const result = plan({ retirementYear: 2036 })
    // The projection shows cents a month, so a year can differ by a few.
    expect(result.today.repaidDebtPayments).toBeCloseTo(0, 0)
    expect(result.effective.annualCost).toBeCloseTo(result.today.inflatedAnnualCost, 0)
  })

  it('removes the payments of the debts repaid before retirement, once, from the inflated cost', () => {
    const result = plan({ retirementYear: 2036 }, { opening: { debts: [loan] }, scenario: saving })
    // The loan is repaid in 40 months: the freed installments no longer count as Cost of Life.
    expect(result.today.repaidDebtPayments).toBeCloseTo(6_000, 1)
    expect(result.today.inflatedAnnualCost - result.effective.annualCost).toBeCloseTo(
      result.today.repaidDebtPayments,
      0,
    )
    expect(result.effective.annualCost).toBeLessThan(result.today.inflatedAnnualCost)
  })
})

describe('Retirement plan: tax on dividends', () => {
  it('splits the total on the gross yield and starts from the net dividends', () => {
    const result = plan({ retirementYear: 2036 }, { yields: { stockMarket: 2.4 }, taxPercent: 20 })
    const row = result.classes.find(({ type }) => type === 'stockMarket')
    expect(row.dividendYieldPercent).toBeCloseTo(3)
    expect(row.taxPercent).toBe(20)
    expect(row.netDividendYieldPercent).toBe(2.4)
    expect(row.capitalAppreciationPercent).toBeCloseTo(row.totalReturnPercent - 3)
    expect(row.dividendAtStart).toBeCloseTo(row.value * 0.024)
    expect(result.result.years[0].income.portfolioDividends).toBeCloseTo(
      result.classes.reduce((sum, { dividendAtStart }) => sum + dividendAtStart, 0),
    )
  })

  it('taxes the yield the user sets for the retirement', () => {
    const result = plan(
      { retirementYear: 2036, dividendYieldPercent: { stockMarket: 5 } },
      { yields: { stockMarket: 2.4 }, taxPercent: 20 },
    )
    const row = result.classes.find(({ type }) => type === 'stockMarket')
    expect(row.netDividendYieldPercent).toBeCloseTo(4)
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
    const result = plan(
      { retirementYear: 2036, dividendGrowthPercent: { stockMarket: 0 } },
      { yields: { stockMarket: 2 } },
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
    const expected = point.costBasis.stockMarket - start.balances.stockMarket * 0.4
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
        point.costBasis[type] - (start.balances[type] * gain) / 100,
        0,
      )
    }
    const flat = plan({ retirementYear: 2036, currentGainPercent: 50 })
    expect(basis(flat, 'fixedIncome')).toBeCloseTo(
      point.costBasis.fixedIncome - start.balances.fixedIncome * 0.5,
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
    const result = plan({ retirementYear: 2036 })
    for (const type of ['stockMarket', 'fixedIncome', 'crypto']) {
      const row = result.classes.find((entry) => entry.type === type)
      expect(row.dividendYieldPercent).toBe(0)
      expect(row.capitalAppreciationPercent).toBeCloseTo(row.totalReturnPercent)
    }
  })
})

describe('Retirement plan: volatilities', () => {
  const volatile = { scenario: { investmentVolatilities: { stockMarket: 22, fixedIncome: 5 } } }
  const volatilities = (state, options = volatile) =>
    retirementMonteCarloOptions(plan(state, options)).volatilities

  it('start from the scenario and are edited apart from it', () => {
    expect(volatilities({})).toMatchObject({ stockMarket: 22, fixedIncome: 5 })
    const edited = plan({ volatilityPercent: { stockMarket: 12 } }, volatile)
    const stockMarket = edited.classes.find(({ type }) => type === 'stockMarket')
    expect(stockMarket).toMatchObject({
      volatilityPercent: 12,
      linked: { volatility: false },
      reference: { volatilityPercent: 22 },
    })
    expect(volatile.scenario.investmentVolatilities.stockMarket).toBe(22)
    expect(volatilities({ volatilityPercent: { stockMarket: 0 } }).stockMarket).toBe(0)
  })

  it('never change the deterministic projection', () => {
    const { result } = plan({ volatilityPercent: { stockMarket: 80 } }, volatile)
    expect(result).toEqual(plan({}, volatile).result)
  })

  it('merge by class, link back with null and ignore values out of range', () => {
    const edited = normalizeRetirementState({ volatilityPercent: { stockMarket: 12, crypto: 90 } })
    const next = normalizeRetirementState(
      { volatilityPercent: { stockMarket: null, crypto: 500 } },
      edited,
    )
    expect(next.volatilityPercent).toEqual({})
    expect(
      normalizeRetirementState({ volatilityPercent: { other: 10 } }, edited).volatilityPercent,
    ).toEqual({ stockMarket: 12, crypto: 90, other: 10 })
  })
})

describe('Retirement plan: portfolio allocation', () => {
  const custom = (allocation, state = {}) => ({
    retirementYear: 2036,
    allocationMode: 'custom',
    allocation,
    ...state,
  })
  const target = { stockMarket: 30, fixedIncome: 50, crypto: 20 }
  const classOf = (result, type) => result.classes.find((entry) => entry.type === type)

  it('keeps the projection by default, and as the target of a custom one until it is edited', () => {
    const base = plan({ retirementYear: 2036 })
    expect(base.allocation).toMatchObject({ mode: 'strategy', changed: false, capitalGainsTax: 0 })
    expect(base.allocation.startingPortfolio).toBe(base.allocation.originalPortfolio)
    for (const allocation of [null, base.allocation.shares]) {
      const same = plan(custom(allocation))
      expect(same.allocation.changed).toBe(false)
      expect(same.result).toEqual(base.result)
    }
    // The shares are remembered, not applied, while the projection is kept.
    expect(plan(custom(target, { allocationMode: 'strategy' })).result).toEqual(base.result)
  })

  it('hands the engine the redistributed balances, basis and income, and nothing else', () => {
    const options = { yields: { stockMarket: 3, fixedIncome: 2 } }
    const base = plan({ retirementYear: 2036 }, options)
    const result = plan(custom(target), options)
    const { allocation } = result
    expect(allocation.capitalGainsTax).toBeGreaterThan(0)
    expect(allocation.startingPortfolio).toBeCloseTo(
      allocation.originalPortfolio - allocation.capitalGainsTax,
    )
    const { classes, ...rest } = result.result.inputs
    const { classes: baseClasses, ...baseRest } = base.result.inputs
    expect(rest).toEqual(baseRest)
    for (const [type, share] of Object.entries(target)) {
      expect(classes[type].value).toBeCloseTo((share / 100) * allocation.startingPortfolio)
      expect(classes[type].capitalAppreciationPercent).toBe(
        baseClasses[type].capitalAppreciationPercent,
      )
    }
    expect(classes.fixedIncome.dividendAtStart).toBeCloseTo(classes.fixedIncome.value * 0.02)
    // A new class has the hypotheses of the scenario and no income that nobody defined.
    expect(classes.crypto).toMatchObject({ dividendAtStart: 0 })
    expect(classes.crypto.costBasis).toBeCloseTo(classes.crypto.value)
    expect(classOf(result, 'crypto').totalReturnPercent).toBeGreaterThan(0)
    // The tax of the transition is paid before the first year and not again in it.
    const [first] = result.result.years
    expect(first.investments.opening).toBeCloseTo(allocation.startingPortfolio)
    expect(first.cash.opening).toBe(base.result.years[0].cash.opening)
  })

  it('taxes the gain of the original holdings, which stays editable', () => {
    const loss = plan(custom({ fixedIncome: 100 }, { gainPercent: { stockMarket: -10 } }))
    expect(loss.allocation.capitalGainsTax).toBe(0)
    expect(loss.allocation.startingPortfolio).toBeCloseTo(loss.allocation.originalPortfolio)
    const gain = plan(custom({ fixedIncome: 100 }, { gainPercent: { stockMarket: 50 } }))
    const { original, gainPercent } = classOf(gain, 'stockMarket')
    expect(gainPercent).toBe(50)
    expect(original.costBasis).toBeCloseTo(original.value / 2)
    expect(gain.allocation.capitalGainsTax).toBeCloseTo(original.value * 0.5 * 0.25)
    const free = plan(custom({ fixedIncome: 100 }, { capitalGainsTaxPercent: 0 }))
    expect(free.allocation.capitalGainsTax).toBe(0)
  })

  it('is calculated again for another year, accumulation or starting portfolio', () => {
    const tax = (state, options) => plan(custom(target, state), options).allocation
    const base = tax()
    const later = tax({ retirementYear: 2041 })
    expect(later.originalPortfolio).toBeGreaterThan(base.originalPortfolio)
    expect(later.capitalGainsTax).not.toBeCloseTo(base.capitalGainsTax)
    expect(later.shares).toEqual(base.shares)
    const other = { scenario: { allocation: { cash: 80, invest: 20, debt: 0 } } }
    expect(tax({}, other).capitalGainsTax).not.toBeCloseTo(base.capitalGainsTax)
    const manual = tax({ startingPortfolio: base.originalPortfolio * 2 })
    expect(manual.capitalGainsTax).toBeCloseTo(base.capitalGainsTax * 2, 1)
  })

  it('gives Monte Carlo the same starting position: exact with zero volatility', () => {
    const zero = { stockMarket: 0, fixedIncome: 0, crypto: 0, other: 0 }
    const result = plan(custom(target, { volatilityPercent: zero, annualCost: 60_000 }))
    const simulation = simulateRetirementMonteCarlo({
      ...retirementMonteCarloOptions(result),
      simulations: 3,
    })
    expect(simulation.years[0].nominal.p50).toBeCloseTo(
      result.allocation.startingPortfolio + result.effective.cash,
      2,
    )
    result.result.years.forEach(({ year, investments, cash }) => {
      expect(simulation.years[year].nominal.p50).toBeCloseTo(investments.closing + cash.closing, 2)
    })
  })

  it('rejects shares that do not add up to 100 and restores the original ones', () => {
    const state = normalizeRetirementState({ allocationMode: 'custom', allocation: target })
    expect(state.allocation).toEqual({ ...target, other: 0 })
    const invalid = { allocation: { stockMarket: 50 }, allocationMode: 'nope' }
    expect(normalizeRetirementState(invalid, state)).toEqual(state)
    expect(() => plan(custom({ stockMarket: 50 }))).toThrow(RangeError)
    const restored = normalizeRetirementState({ allocation: null }, state)
    expect(plan({ ...restored, retirementYear: 2036 }).result).toEqual(
      plan({ retirementYear: 2036 }).result,
    )
  })
})
