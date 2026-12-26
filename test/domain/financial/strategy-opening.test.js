import { describe, expect, it } from 'vitest'
import {
  financialYearAvailableIncomeValue,
  financialYearFlowValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'
import {
  DEFAULT_RETIREMENT_STATE,
  buildRetirementPlan,
} from '../../../src/domain/financial/retirement-plan.js'
import { buildRetirementReference } from '../../../src/domain/financial/retirement-reference.js'
import { buildDynamicStrategy } from '../../../src/domain/financial/strategy-opening.js'
import { upgradeSavedScenario } from '../../../functions/scripts/lib/strategy-scenario-upgrade.mjs'

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
/** Every amount belongs 60/40 to two members. */
const owned = (total, extra = {}) => ({
  total,
  // What the snapshot of an expense is read from.
  effective: total,
  memberValues: { ana: total * 0.6, leo: total * 0.4 },
  ...extra,
})
const group = (categories) => ({
  categories: Object.fromEntries(
    Object.entries(categories).map(([categoryId, subcategories]) => [
      categoryId,
      {
        subcategories: Object.fromEntries(
          Object.entries(subcategories).map(([id, items]) => {
            const total = Object.values(items).reduce((sum, item) => sum + item.total, 0)
            return [id, { items, ...owned(total) }]
          }),
        ),
      },
    ]),
  ),
})

function yearWith({ investments = {}, assets = {}, rent = {}, paymentLink = 'home-loan' } = {}) {
  const month = {
    income: group({
      employment: { salary: { pay: owned(3_500) } },
      rental: { residential_rent: { flat: owned(500, rent) } },
      investments,
    }),
    expenses: group({
      housing: { mortgage: { quota: owned(600, { liabilityId: paymentLink }) } },
      food: { groceries: { food: owned(2_400) } },
    }),
    assets: group({
      cash: { savings_account: { savings: owned(15_000), current: owned(5_000) } },
      investment: { brokerage: { fund: owned(100_000) } },
      ...assets,
    }),
    liabilities: group({ mortgage: { mortgage: { 'home-loan': owned(100_000) } } }),
  }
  return { months: Object.fromEntries(MONTHS.map((id) => [id, month])) }
}
const dividend = (extra = {}) => ({
  dividends: {
    div: owned(187.5, { portfolioAssetId: 'fund', disposablePercentage: 60, ...extra }),
  },
})
const scenario = {
  allocation: { cash: 20, invest: 60, debt: 20 },
  inflationAnnualPercent: 2,
  horizonYears: 5,
  freedDebtPayments: 'save',
}
const build = (financialYear, options = {}) =>
  buildDynamicStrategy({
    financialYear,
    month: '06',
    scenario,
    asOfDate: '2026-06-15',
    cashAssets: [
      { id: 'savings', detail: { cash: { annualReturnPercent: 2 } } },
      { id: 'current', detail: { cash: { annualReturnPercent: 2 } } },
    ],
    investmentAssets: [
      {
        id: 'fund',
        detail: {
          portfolio: { summary: { totalDividendsReceived: 3_000, annualDividendIncome: 2_250 } },
        },
      },
    ],
    liabilityModels: [
      {
        id: 'home-loan',
        categoryId: 'mortgage',
        ownership: {
          mode: 'shared',
          shares: [
            { memberId: 'ana', percentage: 60 },
            { memberId: 'leo', percentage: 40 },
          ],
        },
        detail: {
          mortgage: { amortizationType: 'french', annualInterestRate: 3, monthlyPayment: 600 },
        },
      },
    ],
    ...options,
  })
const homeSavings = (financialYear, memberId = 'all') =>
  (financialYearAvailableIncomeValue(financialYear, memberId) -
    financialYearFlowValue(financialYear, 'expenses', memberId)) /
  12

describe('opening of the dynamic strategy', () => {
  it('turns the Financial Model into example E1 of the contract', () => {
    const result = build(yearWith({ investments: dividend() }))
    expect(result.opening).toMatchObject({ ordinaryIncome: 4_000, unlinkedIncome: 0, cash: 20_000 })
    expect(result.assumptions.classes.stockMarket).toMatchObject({
      grossYield: { value: 3, source: 'model' },
      incomeTax: { value: 25, source: 'model' },
    })
    const first = projectStrategy(result).monthlyPoints[1]
    expect(first.flow.savingsCapacity).toBe(1_112.5)
    expect(first.balances.stockMarket).toBe(101_069.87)
    expect(first.netWorth).toBe(21_897.91)
  })

  it.each(['all', 'ana', 'leo'])('starts from the savings Home shows (%s)', (memberId) => {
    const year = yearWith({
      investments: {
        ...dividend(),
        interest: { bank: owned(40, { portfolioAssetId: 'savings', disposablePercentage: 50 }) },
        bonds: { loose: owned(80, { disposablePercentage: 25 }) },
      },
    })
    const first = projectStrategy(build(year, { memberId })).monthlyPoints[1]
    expect(first.flow.savingsCapacity).toBeCloseTo(homeSavings(year, memberId), 2)
  })

  it('uses the member share of the installment, the debt and the linked expense', () => {
    const { opening } = build(yearWith(), { memberId: 'leo' })
    expect(opening.debts[0]).toMatchObject({
      balance: 40_000,
      monthlyPayment: 240,
      linkedPayment: 240,
    })
    expect(opening.costOfLife).toBe(1_200)
  })

  it('gives an account its linked interest or its own return, never both', () => {
    const interest = { interest: { bank: owned(37.5, { portfolioAssetId: 'savings' }) } }
    const { assumptions, linked } = build(yearWith({ investments: interest }))
    // 450 a year linked to `savings` and 2% of the 5,000 of `current`.
    expect(linked.cash.linkedNetYieldPercent).toBeCloseTo(2.25, 10)
    expect(linked.cash.modelYieldPercent).toBeCloseTo(0.5, 10)
    expect(assumptions.cash.netYieldPercent).toBeCloseTo(2.75, 10)
    // The linked interest is all available; the return of the other account stays in it.
    expect(assumptions.cash.reinvestment.value).toBeCloseTo((100 / 550) * 100, 10)
  })

  it('keeps unlinked investment income constant and reports it', () => {
    const year = yearWith({
      investments: { dividends: { loose: owned(100, { disposablePercentage: 60 }) } },
    })
    const result = build(year)
    expect(result.opening.unlinkedIncome).toBe(60)
    expect(result.notices.unlinkedIncome).toMatchObject({ annual: 1_200, reinvestedAnnual: 480 })
    expect(result.assumptions.classes.stockMarket.appreciation.value).toBe(7)
    expect(projectStrategy(result).monthlyPoints[60].flow.unlinkedIncome).toBe(60)
  })

  it('leaves an unlinked installment in Living Expenses and reports the debt', () => {
    const result = build(yearWith({ paymentLink: null }))
    expect(result.notices.unlinkedDebtIds).toEqual(['home-loan'])
    expect(projectStrategy(result).monthlyPoints[1].flow).toMatchObject({
      livingExpenses: 3_000,
      debtPayments: 0,
    })
  })

  it('reports a rent without a property only when there are investment properties', () => {
    const flat = { real_estate: { rental_property: { flat: owned(200_000) } } }
    expect(build(yearWith({ assets: flat })).notices.unlinkedRents).toHaveLength(1)
    expect(build(yearWith()).notices.unlinkedRents).toEqual([])
  })

  it('reports a debt without a repayment model, but not a credit card', () => {
    const { notices } = build(yearWith(), { liabilityModels: [] })
    expect(notices.unmodeledDebts.map(({ id }) => id)).toEqual(['home-loan'])
    expect(build(yearWith()).notices.unmodeledDebts).toEqual([])
  })

  it('takes a linked rent out of the suggested appreciation and keeps it as ordinary income', () => {
    const year = yearWith({
      rent: { propertyAssetId: 'flat-asset' },
      assets: { real_estate: { rental_property: { 'flat-asset': owned(200_000) } } },
    })
    const result = build(year)
    // 6,000 of rent over 200,000: 5% becomes 2%.
    expect(result.assumptions.classes.realEstate.appreciation.value).toBeCloseTo(2, 10)
    expect(result.opening.ordinaryIncome).toBe(4_000)
  })

  describe('properties with a valuation model', () => {
    const model = {
      schemaVersion: 2,
      purchasePrice: 200_000,
      purchaseDate: '2024-01-01',
      annualAppreciationRate: 3,
    }
    const year = yearWith({
      assets: {
        real_estate: {
          rental_property: { flat: owned(200_000) },
          primary_home: { home: owned(300_000) },
        },
      },
    })
    const realEstateAssets = [
      { id: 'flat', subcategoryId: 'rental_property', detail: { realEstate: model } },
      { id: 'home', subcategoryId: 'primary_home', detail: { realEstate: model } },
    ]

    it('counts the home only in Net Worth, and both follow their model', () => {
      const result = build(year, { realEstateAssets })
      const { monthlyPoints } = projectStrategy(result)
      expect(monthlyPoints[0].balances.realEstate).toBe(200_000)
      expect(monthlyPoints[0].netWorth).toBe(520_000)
      expect(result.opening.otherNetWorth[0]).toBe(300_000)
      expect(result.opening.otherNetWorth[12]).toBeGreaterThan(300_000)
      expect(monthlyPoints[12].balances.realEstate).toBeCloseTo(
        result.opening.modeledRealEstate[12],
        2,
      )
    })

    it('lets the scenario value the investment property, never the home', () => {
      const { opening } = build(year, {
        realEstateAssets,
        scenario: { ...scenario, realEstateValuation: 'scenario' },
      })
      expect(opening.modeledRealEstate).toBeNull()
      expect(opening.otherNetWorth[12]).toBeGreaterThan(300_000)
    })

    it('reports a model that cannot be calculated and keeps its value', () => {
      const broken = [
        { ...realEstateAssets[0], detail: { realEstate: { ...model, schemaVersion: 1 } } },
      ]
      const result = build(year, { realEstateAssets: broken })
      expect(result.notices.models).toHaveLength(1)
      expect(result.opening.modeledRealEstate[60]).toBe(200_000)
    })
  })

  it('upgrades a saved scenario the same way for every member', () => {
    const financialYear = yearWith({ investments: dividend() })
    const saved = { id: 'a', investmentReturns: { stockMarket: 8 } }
    const upgraded = (memberId) =>
      upgradeSavedScenario({ financialYear, month: '06', memberId, scenario: saved }).scenario
    // 3% of 100,000 is 2,250 net at the 25% estimate: 8% keeps 5% of appreciation.
    expect(upgraded('all').assumptions.stockMarket).toEqual({ appreciationPercent: 5 })
    expect(upgraded('leo')).toEqual(upgraded('all'))
  })

  it('hands every income to the retirement once', () => {
    const year = yearWith({
      investments: {
        ...dividend(),
        interest: {
          bank: owned(30, { portfolioAssetId: 'savings' }),
          loose: owned(10, {}),
        },
        bonds: { coupon: owned(100, { portfolioAssetId: 'treasury' }) },
      },
      assets: {
        investment: {
          brokerage: { fund: owned(100_000) },
          bonds: { treasury: owned(40_000) },
        },
      },
    })
    for (const { income } of Object.values(year.months)) {
      income.categories.pensions_benefits = {
        subcategories: { pension: { items: { widow: owned(200) }, ...owned(200) } },
      }
    }
    const strategy = build(year)
    const { opening, assumptions, notices } = strategy
    const plan = buildRetirementPlan({
      state: { ...DEFAULT_RETIREMENT_STATE, retirementYear: 2030 },
      asOfDate: '2026-06-15',
      scenario,
      assumptions,
      debts: opening.debts,
      projectionUntil: () => projectStrategy(strategy),
      reference: buildRetirementReference({
        financialYear: year,
        unlinkedIncome: notices.unlinkedIncome.items,
      }),
    })
    expect(plan).toMatchObject({ status: 'ready', month: 43 })
    // The dividend, the coupon and the bank interest are the yield of what is held, not sources.
    expect(plan.sources.map(({ id, type }) => [id, type])).toEqual([
      ['flat', 'rental'],
      ['widow', 'pension'],
      ['loose', 'other'],
    ])
    const point = projectStrategy(strategy).monthlyPoints[43]
    const [first] = plan.result.years
    expect(first.income.portfolioDividends).toBeCloseTo(
      point.balances.stockMarket * 0.0225 + point.balances.fixedIncome * 0.03,
      1,
    )
    expect(first.income.rental).toBeCloseTo(6_000 * 1.02 ** (43 / 12), 4)
    expect(first.income.other).toBe(120)
    // 360 linked to `savings` and 2% of the 5,000 of `current`, over 20,000.
    expect(plan.effective.cashReturnPercent).toBeCloseTo(2.3, 10)
    expect(plan.debtPayments[0]).toBe(7_200)
    expect(plan.recurringCost).toBeCloseTo(28_800 * 1.02 ** (43 / 12), 0)
  })

  it('does not change the Financial Model', () => {
    const year = yearWith({ investments: dividend() })
    const before = structuredClone(year)
    projectStrategy(build(year))
    expect(year).toEqual(before)
  })
})
