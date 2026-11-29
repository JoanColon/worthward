import { describe, expect, it } from 'vitest'
import {
  applyTrackingMonth,
  updateFinancialYearProjection,
} from '../../functions/features/financial-years/projection.js'
import {
  financialYearExpenseItemValue,
  financialYearMonthValue,
  financialYearValue,
} from '../../functions/shared/positions/annual-projection.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }

function buildCompleteProjection(options) {
  return updateFinancialYearProjection({}, {
    ...options,
    sections: ['assets', 'liabilities', 'income', 'expenses'],
  })
}

function projection() {
  return buildCompleteProjection({
    year: 2026,
    config: {
      assets: { categories: { cash: { enabled: true } } },
      liabilities: { categories: { mortgage: { enabled: true } } },
      expenses: {
        categories: {
          food: { enabled: true },
        },
      },
      income: { categories: {} },
    },
    assets: [
      {
        id: 'account',
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: 'Account',
        notes: '',
        currentValue: 1000,
        ownership,
      },
    ],
    liabilities: [
      {
        id: 'home',
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Mortgage',
        notes: '',
        balance: 400,
        ownership,
      },
    ],
    expenses: [
      {
        id: 'groceries',
        categoryId: 'food',
        subcategoryId: 'groceries',
        itemName: 'Weekly groceries',
        notes: '',
        estimate: { amount: 500, frequency: 'monthly' },
        necessity: 'lifestyle',
        ownership,
      },
    ],
    trackingMonths: {},
  })
}

describe('server financial year projection', () => {
  it('uses one client selector for canonical and edited expense values', () => {
    expect(
      financialYearExpenseItemValue({ source: 'tracked', effective: 437 }, 500),
    ).toBe(437)
    expect(financialYearExpenseItemValue({ source: 'model', effective: 500 }, 600)).toBe(600)
    expect(financialYearExpenseItemValue({ source: 'model', effective: 500 })).toBe(500)
  })

  it('creates the twelve estimated months from the current model', () => {
    const result = projection()

    expect(Object.keys(result.months)).toHaveLength(12)
    expect(result.totals).toBeUndefined()
    expect(result.schemaVersion).toBe(1)
    expect(result.months['01'].assets.total).toBeUndefined()
    expect(result.months['01'].assets.categories.cash.total).toBeUndefined()
    expect(financialYearMonthValue(result, '01', 'assets')).toBe(1000)
    expect(financialYearMonthValue(result, '01', 'liabilities')).toBe(400)
    expect(financialYearMonthValue(result, '01', 'netWorth')).toBe(600)
    expect(financialYearMonthValue(result, '12', 'netWorth')).toBe(600)
    expect(financialYearValue(result, 'expenses')).toBe(6000)
    expect(
      result.months['01'].assets.categories.cash.subcategories.current_account.items.account
        .itemName,
    ).toBe('Account')
    expect(
      result.months['01'].liabilities.categories.mortgage.subcategories.mortgage.items.home
        .itemName,
    ).toBe('Mortgage')
    expect(result.months['10'].expenses.categories.food.subcategories.groceries.source).toBe(
      'model',
    )
    expect(
      result.months['10'].expenses.categories.food.subcategories.groceries.items.groceries
        .necessity,
    ).toBe('lifestyle')
  })

  it('uses simple asset values and ignores obsolete income values in model configuration', () => {
    const result = buildCompleteProjection({
      year: 2026,
      config: {
        assets: { categories: { cash: { enabled: true, manualValue: 2500, ownership } } },
        liabilities: { categories: {} },
        expenses: {
          categories: {
            housing: { enabled: true },
          },
        },
        income: { categories: { other: { enabled: true, manualValue: 12000, ownership } } },
      },
    })

    expect(financialYearMonthValue(result, '01', 'assets')).toBe(2500)
    expect(financialYearValue(result, 'expenses')).toBe(0)
    expect(financialYearValue(result, 'income')).toBe(0)
  })

  it('distributes annual income cents without changing the annual amount', () => {
    const result = buildCompleteProjection({
      year: 2026,
      config: { income: { categories: { employment: { enabled: true } } } },
      income: [
        {
          id: 'salary',
          categoryId: 'employment',
          subcategoryId: 'salary',
          itemName: 'Main salary',
          notes: 'Primary employment',
          calculation: { mode: 'annual_salary', annualAmount: 100, paymentsPerYear: 12 },
          disposablePercentage: 80,
          ownership,
        },
      ],
    })

    expect(financialYearMonthValue(result, '01', 'income')).toBe(8.34)
    expect(financialYearMonthValue(result, '12', 'income')).toBe(8.33)
    expect(financialYearValue(result, 'income')).toBe(100)
    expect(
      result.months['01'].income.categories.employment.subcategories.salary.items.salary
        .disposablePercentage,
    ).toBe(80)
    expect(
      result.months['01'].income.categories.employment.subcategories.salary.items.salary.notes,
    ).toBe('Primary employment')
  })

  it('does not rewrite closed position months when assets change in December', () => {
    const original = projection()
    original.months['11'].positionStatus = 'closed'
    original.months['11'].positionAsOf = '2026-11-30'
    const updated = updateFinancialYearProjection(original, {
      year: 2026,
      config: { assets: { categories: { cash: { enabled: true } } } },
      assets: [
        {
          id: 'account',
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Account',
          notes: '',
          currentValue: 1200,
          ownership,
        },
      ],
      sections: ['assets'],
      positionFromMonths: { assets: '12' },
    })

    expect(financialYearMonthValue(updated, '01', 'assets')).toBe(1000)
    expect(financialYearMonthValue(updated, '12', 'assets')).toBe(1200)
    expect(updated.months['01'].liabilities).toEqual(original.months['01'].liabilities)
    expect(updated.months['01'].expenses).toEqual(original.months['01'].expenses)
    expect(financialYearMonthValue(updated, '01', 'netWorth')).toBe(600)
    expect(financialYearMonthValue(updated, '12', 'netWorth')).toBe(800)
    expect(updated.months['11']).toMatchObject({
      positionStatus: 'closed',
      positionAsOf: '2026-11-30',
    })
  })

  it('does not rewrite closed flow months when income and expense models change', () => {
    const original = projection()
    original.months['02'].positionStatus = 'closed'
    const previousExpense = original.months['02'].expenses
    const previousIncome = original.months['02'].income
    const updated = updateFinancialYearProjection(original, {
      year: 2026,
      config: {
        expenses: { categories: { food: { enabled: true } } },
        income: { categories: { employment: { enabled: true } } },
      },
      expenses: [
        {
          id: 'groceries',
          categoryId: 'food',
          subcategoryId: 'groceries',
          itemName: 'Weekly groceries',
          notes: '',
          estimate: { amount: 900, frequency: 'monthly' },
          ownership,
        },
      ],
      income: [
        {
          id: 'salary',
          categoryId: 'employment',
          subcategoryId: 'salary',
          itemName: 'Salary',
          notes: '',
          calculation: { mode: 'monthly_schedule', monthlyAmount: 3000 },
          ownership,
        },
      ],
      sections: ['expenses', 'income'],
    })

    expect(updated.months['02'].expenses).toEqual(previousExpense)
    expect(updated.months['02'].income).toEqual(previousIncome)
    expect(financialYearMonthValue(updated, '03', 'expenses')).toBe(900)
    expect(financialYearMonthValue(updated, '03', 'income')).toBe(3000)
  })

  it('stops a linked mortgage expense after payoff without changing its model amount', () => {
    const result = buildCompleteProjection({
      year: 2026,
      config: {
        expenses: { categories: { housing: { enabled: true } } },
        liabilities: { categories: { mortgage: { enabled: true } } },
      },
      liabilities: [
        {
          id: 'mortgage-a',
          categoryId: 'mortgage',
          subcategoryId: 'mortgage',
          itemName: 'Home loan',
          balance: 500,
          ownership,
          detail: {
            mortgage: {
              schemaVersion: 2,
              originalPrincipal: 500,
              annualInterestRate: 0,
              monthlyPayment: 500,
              startDate: '2026-01-01',
              termMonths: 12,
              amortizationType: 'french',
              fixedRate: true,
              balanceAnchor: { amount: 500, date: '2026-01-01' },
            },
          },
        },
      ],
      expenses: [
        {
          id: 'mortgage-expense',
          categoryId: 'housing',
          subcategoryId: 'mortgage_rent',
          itemName: 'Mortgage payment',
          notes: '',
          estimate: { amount: 500, frequency: 'monthly' },
          monthlyAmounts: Object.fromEntries(
            [
              'january',
              'february',
              'march',
              'april',
              'may',
              'june',
              'july',
              'august',
              'september',
              'october',
              'november',
              'december',
            ].map((month) => [month, 500]),
          ),
          liabilityId: 'mortgage-a',
          ownership,
        },
      ],
    })

    expect(financialYearMonthValue(result, '01', 'expenses')).toBe(0)
    expect(financialYearMonthValue(result, '02', 'expenses')).toBe(500)
    expect(financialYearMonthValue(result, '03', 'expenses')).toBe(0)
    expect(financialYearValue(result, 'expenses')).toBe(500)
  })

  it('updates a historical tracked month without changing its stored estimates', () => {
    const original = projection()
    original.months['10'].positionStatus = 'closed'
    const updated = applyTrackingMonth(original, '10', {
      categories: {
        groceries: { items: [{ itemId: 'groceries', amount: 437, ownership }] },
      },
      reconciliation: { groceries: { decision: 'tracked' } },
    })

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 437,
      source: 'tracked',
    })
    expect(updated.months['10'].positionStatus).toBe('closed')
    expect(financialYearValue(updated, 'expenses')).toBe(5937)
    expect(
      updated.months['10'].expenses.categories.food.subcategories.groceries.items.groceries.actual,
    ).toBe(437)
    expect(financialYearValue(original, 'expenses')).toBe(6000)
    expect(updated.schemaVersion).toBe(1)
  })

  it('adds tracked actuals to the planned amount for a combined month', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      categories: {
        groceries: { items: [{ itemId: 'groceries', amount: 437, ownership }] },
      },
      reconciliation: { groceries: { decision: 'combined' } },
    })

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 937,
      source: 'combined',
      memberValues: { 'member-a': 937 },
    })
    expect(
      updated.months['10'].expenses.categories.food.subcategories.groceries.items.groceries,
    ).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 937,
      source: 'combined',
      memberValues: { 'member-a': 937 },
    })
    expect(financialYearValue(updated, 'expenses')).toBe(6437)
  })

  it('keeps the tracked actual when a historical month uses the model', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      categories: {
        groceries: { items: [{ itemId: 'groceries', amount: 437, ownership }] },
      },
    })

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 500,
      source: 'model',
      actualMemberValues: { 'member-a': 437 },
    })
    expect(financialYearValue(updated, 'expenses')).toBe(6000)
  })

  it('treats malformed tracked item collections as empty instead of retrying forever', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      categories: { groceries: { items: { malformed: true } } },
      reconciliation: { groceries: { decision: 'tracked' } },
    })

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      actual: 0,
      effective: 0,
      source: 'tracked',
    })
  })
})
