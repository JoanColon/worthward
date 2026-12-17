import { buildFinancialYearFixture } from '../../support/financial-year-fixture.js'
import { describe, expect, it } from 'vitest'
import {
  buildAnnualPlan,
  composeCurrentYear,
} from '../../../functions/shared/positions/annual-plan.js'
import {
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from '../../../functions/shared/positions/month-builders.js'
import { calculatePositionsAt } from '../../../functions/shared/positions/position-calculations.js'
import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
  financialYearMonthCategoryValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'

const ASSET_SECTIONS = ['assets', 'liabilities', 'income', 'expenses']
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'member-a', percentage: 60 },
    { memberId: 'member-b', percentage: 40 },
  ],
}
const single = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
const free = { tier: 'free', expiresAt: null, lastProEndedAt: '2025-06-15T12:00:00.000Z' }
const monthly = (amount) => Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, amount]))

function model() {
  return {
    year: 2026,
    asOfDate: '2026-12-08',
    config: {
      assets: {
        categories: {
          cash: { enabled: true },
          investment: { enabled: true },
          real_estate: { enabled: true },
          other: { enabled: true },
        },
      },
      liabilities: { categories: { mortgage: { enabled: true }, loan: { enabled: true } } },
      income: { categories: { employment: { enabled: true }, investments: { enabled: true } } },
      expenses: {
        categories: {
          food: { enabled: true },
          housing: { enabled: true },
          leisure: { enabled: true },
        },
      },
    },
    assets: [
      {
        id: 'other-estimate',
        categoryId: 'other',
        subcategoryId: 'other',
        itemName: 'Other',
        notes: '',
        currentValue: 750,
        detail: {},
        valueSource: 'manual',
        entryMode: 'simple',
        ownership: shared,
      },
      {
        id: 'account',
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: 'Account',
        notes: 'main',
        currentValue: 1234.56,
        ownership: shared,
      },
      {
        id: 'portfolio',
        categoryId: 'investment',
        subcategoryId: 'stocks',
        itemName: 'Portfolio',
        currentValue: 20_000.5,
        valueSource: 'model',
        ownership: single,
        detail: {
          portfolio: {
            spreadsheetId: 'sheet',
            source: 'google_sheets',
            cache: { lastCheckedAt: 1 },
          },
        },
      },
      {
        id: 'flat',
        categoryId: 'real_estate',
        subcategoryId: 'primary_home',
        itemName: 'Flat',
        currentValue: 100_000,
        valueSource: 'model',
        ownership: shared,
        detail: {
          realEstate: {
            schemaVersion: 2,
            purchasePrice: 100_000,
            purchaseDate: '2020-01-01',
            annualAppreciationRate: 10,
          },
        },
      },
    ],
    liabilities: [
      {
        id: 'home-loan',
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Home loan',
        balance: 90_000,
        valueSource: 'model',
        ownership: shared,
        detail: {
          mortgage: {
            schemaVersion: 2,
            originalPrincipal: 120_000,
            annualInterestRate: 3,
            monthlyPayment: 800,
            startDate: '2024-01-01',
            termMonths: 240,
            amortizationType: 'french',
            fixedRate: true,
            balanceAnchor: { amount: 120_000, date: '2024-01-01' },
          },
        },
      },
      {
        id: 'car-loan',
        categoryId: 'loan',
        subcategoryId: 'car',
        itemName: 'Car',
        balance: 5000,
        ownership: single,
      },
    ],
    income: [
      {
        id: 'salary',
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: 'Salary',
        calculation: { mode: 'annual_salary', annualAmount: 36_000, paymentsPerYear: 14 },
        disposablePercentage: 80,
        ownership: single,
      },
      {
        id: 'dividends',
        categoryId: 'investments',
        subcategoryId: 'dividends',
        itemName: 'Dividends',
        calculation: { mode: 'recurring', amount: 1200, frequency: 'yearly' },
        ownership: shared,
      },
    ],
    expenses: [
      {
        id: 'groceries',
        categoryId: 'food',
        subcategoryId: 'groceries',
        itemName: 'Groceries',
        notes: '',
        estimate: { amount: 500, frequency: 'monthly' },
        necessity: 'essential',
        ownership: shared,
      },
      {
        id: 'mortgage-payment',
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Mortgage payment',
        notes: '',
        estimate: { amount: 800, frequency: 'monthly' },
        monthlyAmounts: monthly(800),
        liabilityId: 'home-loan',
        necessity: 'essential',
        ownership: shared,
      },
      {
        id: 'trips',
        categoryId: 'leisure',
        subcategoryId: 'travel',
        itemName: 'Trips',
        notes: '',
        estimate: { amount: 600, frequency: 'quarterly' },
        necessity: 'lifestyle',
        ownership: single,
      },
    ],
  }
}

/** The current engine's creation path: the same steps `rebuildFinancialYear` performs. */
function currentEngine(source, entitlement, trackingMonths = {}) {
  const positions = calculatePositionsAt({
    assets: source.assets,
    liabilities: source.liabilities,
    asOfDate: source.asOfDate,
    workspaceEntitlement: entitlement,
  })
  return buildFinancialYearFixture(
    {},
    {
      year: source.year,
      config: source.config,
      assets: positions.assets,
      liabilities: positions.liabilities,
      income: source.income,
      expenses: source.expenses,
      trackingMonths,
      sections: ASSET_SECTIONS,
      positionObservedMonth: source.asOfDate.slice(5, 7),
      workspaceEntitlement: entitlement,
      asOfDate: source.asOfDate,
    },
  )
}

const plan = (source, entitlement) =>
  buildAnnualPlan({ ...source, workspaceEntitlement: entitlement })

describe('buildAnnualPlan', () => {
  it.each([
    ['Pro', pro],
    ['Free after Pro', free],
  ])(
    'matches the current engine month for month for the same sources (%s)',
    (_label, entitlement) => {
      const source = model()
      const result = plan(source, entitlement)

      expect(Object.keys(result.months).sort()).toEqual([
        '01',
        '02',
        '03',
        '04',
        '05',
        '06',
        '07',
        '08',
        '09',
        '10',
        '11',
        '12',
      ])
      expect(result.months).toEqual(currentEngine(source, entitlement).months)
      expect(result.schemaVersion).toBe(2)
      expect(result.year).toBe(2026)
    },
  )

  it('exercises dynamic models, ownership, mortgage calendar and simple categories', () => {
    const result = plan(model(), pro)

    expect(financialYearMonthCategoryValue(result, '06', 'assets', 'real_estate')).toBeGreaterThan(
      100_000,
    )
    expect(financialYearMonthCategoryValue(result, '06', 'assets', 'other')).toBe(750)
    expect(financialYearMonthCategoryValue(result, '06', 'assets', 'other', 'member-b')).toBe(300)
    expect(financialYearFlowValue(result, 'income')).toBeGreaterThan(0)
    expect(financialYearFlowValue(result, 'expenses', 'member-b')).toBeGreaterThan(0)
  })

  it('reads identically through every existing selector', () => {
    const source = model()
    const result = plan(source, pro)
    const engine = currentEngine(source, pro)

    for (const memberId of ['all', 'member-a', 'member-b']) {
      for (const section of ['assets', 'liabilities', 'netWorth']) {
        expect(financialYearMonthValue(result, '12', section, memberId)).toBe(
          financialYearMonthValue(engine, '12', section, memberId),
        )
      }
      expect(financialYearFlowValue(result, 'expenses', memberId)).toBe(
        financialYearFlowValue(engine, 'expenses', memberId),
      )
      expect(financialYearAvailableIncomeValue(result, memberId)).toBe(
        financialYearAvailableIncomeValue(engine, memberId),
      )
      expect(financialYearExpenseNecessityValue(result, 'lifestyle', memberId)).toBe(
        financialYearExpenseNecessityValue(engine, 'lifestyle', memberId),
      )
    }
  })

  it('is the model plan: tracking and decisions never enter it', () => {
    const source = model()
    const tracking = {
      '2026-03': {
        id: '2026-03',
        entries: [{ id: 'e1', itemId: 'groceries', amount: 90, ownership: shared }],
        reconciliation: { groceries: { decision: 'tracked' } },
      },
    }
    const reconciled = currentEngine(source, pro, tracking)
    const result = plan(source, pro)
    const planned = result.months['03'].expenses.categories.food.subcategories.groceries
    const applied = reconciled.months['03'].expenses.categories.food.subcategories.groceries

    expect(applied.effective).toBe(90)
    expect(planned.effective).toBe(planned.estimated)
    expect(planned.actual).toBeNull()
    expect(planned.estimated).toBe(applied.estimated)
    expect(planned.items.groceries.source).toBe('model')
    for (const section of ['assets', 'liabilities', 'income']) {
      expect(result.months['03'][section]).toEqual(reconciled.months['03'][section])
    }
    expect(result.months['04'].expenses).toEqual(reconciled.months['04'].expenses)
  })

  it('is the one-month builders composed, with no persistence metadata', () => {
    const source = model()
    const result = plan(source, pro)
    const positions = calculatePositionsAt({
      assets: source.assets,
      liabilities: source.liabilities,
      asOfDate: source.asOfDate,
      workspaceEntitlement: pro,
    })

    expect(result.months['07'].assets).toEqual(
      buildPositionMonth(source.config.assets.categories, positions.assets, 'currentValue', {
        asOfDate: source.asOfDate,
      }),
    )
    expect(result.months['07'].income).toEqual(
      buildIncomeMonth(source.config.income.categories, source.income, 6),
    )
    expect(result.months['07'].expenses).toEqual(
      buildExpenseMonth(
        source.config.expenses.categories,
        source.expenses,
        undefined,
        'july',
        source.liabilities,
        2026,
        6,
        pro,
      ),
    )
    expect(Object.keys(result).sort()).toEqual(['months', 'schemaVersion', 'year'])
    for (const month of Object.values(result.months)) {
      expect(Object.keys(month).sort()).toEqual(['assets', 'expenses', 'income', 'liabilities'])
    }
  })

  it('is deterministic, pure and independent of any history', () => {
    const source = model()
    const snapshot = structuredClone(source)

    const first = plan(source, pro)
    expect(source).toEqual(snapshot)
    expect(plan(structuredClone(source), pro)).toEqual(first)
  })

  it('plans an empty model and rejects an invalid year', () => {
    const empty = buildAnnualPlan({ year: 2026, asOfDate: '2026-12-08' })

    expect(financialYearFlowValue(empty, 'expenses')).toBe(0)
    expect(financialYearMonthValue(empty, '12', 'netWorth')).toBe(0)
    expect(() => buildAnnualPlan({ year: 1999 })).toThrow('A valid financial year is required')
  })
})

describe('composeCurrentYear', () => {
  const plan = buildAnnualPlan(model())
  const marker = (value, positionStatus = 'closed') => ({
    positionStatus,
    income: { categories: { marker: { total: value } } },
  })

  it('uses recorded months through the open month and marks the plan as projected', () => {
    const recorded = {
      id: '2026',
      year: 2026,
      months: {
        '01': marker(1),
        '02': marker(2),
        '03': marker(3, 'current'),
        '04': marker(4),
      },
    }
    const composed = composeCurrentYear({ recorded, plan, month: '03' })

    expect(Object.keys(composed.months).sort()).toEqual(Object.keys(plan.months).sort())
    expect(composed.months['01']).toBe(recorded.months['01'])
    expect(composed.months['03']).toBe(recorded.months['03'])
    // A recorded future month (legacy projection) never wins over the model plan.
    expect(composed.months['04']).toEqual({ ...plan.months['04'], positionStatus: 'projected' })
    expect(composed.months['12'].positionStatus).toBe('projected')
    expect(composed.year).toBe(2026)
  })

  it('never invents past months or promotes an unobserved month to a record', () => {
    const composed = composeCurrentYear({
      recorded: {
        year: 2026,
        months: { '01': marker(1), '02': { ...marker(2), positionStatus: undefined } },
      },
      plan,
      month: '04',
    })

    expect(composed.months['01']).toBeDefined()
    expect(composed.months['02']).toBeUndefined()
    expect(composed.months['03']).toBeUndefined()
    // Only the open month falls back to the plan, as the model's observation of today.
    expect(composed.months['04']).toEqual({
      ...plan.months['04'],
      positionStatus: 'current',
      positionSource: 'model',
    })
    expect(composed.flowBasis).toEqual(plan.months)
  })

  it('returns the plan when there are no records and the record when there is no plan', () => {
    expect(composeCurrentYear({ plan, month: '12' }).months['12'].positionStatus).toBe('current')
    expect(composeCurrentYear({ recorded: { year: 2026, months: {} }, month: '03' })).toEqual({
      year: 2026,
      months: {},
    })
  })
})
