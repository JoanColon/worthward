import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { describe, expect, it } from 'vitest'
import { applyTrackingMonth } from '../../functions/features/financial-years/projection.js'
import {
  financialYearMonthItemValue,
  financialYearMonthValue,
  financialYearValue,
} from '../../functions/shared/positions/annual-projection.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }

function buildCompleteProjection(options) {
  return buildFinancialYearFixture({}, {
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
    const month = (item) => ({
      months: { '01': { expenses: { categories: { food: { subcategories: { groceries: { items: { a: item } } } } } } } },
    })
    expect(financialYearMonthItemValue(month({ source: 'tracked', effective: 437, total: 500 }), '01', 'expenses', 'a')).toBe(437)
    expect(financialYearMonthItemValue(month({ source: 'model', effective: 500, total: 600 }), '01', 'expenses', 'a')).toBe(500)
  })

  it('creates the twelve estimated months from the current model', () => {
    const result = projection()

    expect(Object.keys(result.months)).toHaveLength(12)
    expect(result.totals).toBeUndefined()
    expect(result.schemaVersion).toBe(2)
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
    expect(
      result.months['10'].expenses.categories.food.subcategories.groceries.items.groceries.source,
    ).toBe('model')
    expect(
      result.months['10'].expenses.categories.food.subcategories.groceries.items.groceries
        .necessity,
    ).toBe('lifestyle')
  })

  it('uses simple asset items and ignores obsolete income values in model configuration', () => {
    const result = buildCompleteProjection({
      year: 2026,
      config: {
        assets: { categories: { cash: { enabled: true } } },
        liabilities: { categories: {} },
        expenses: {
          categories: {
            housing: { enabled: true },
          },
        },
        income: { categories: { other: { enabled: true } } },
      },
      assets: [
        {
          id: 'estimate',
          categoryId: 'cash',
          subcategoryId: 'cash_other',
          itemName: 'Cash & savings',
          notes: '',
          currentValue: 2500,
          detail: {},
          valueSource: 'manual',
          entryMode: 'simple',
          ownership,
        },
      ],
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


  it('does not rewrite closed flow months when income and expense models change', () => {
    const original = projection()
    original.months['02'].positionStatus = 'closed'
    const previousExpense = original.months['02'].expenses
    const previousIncome = original.months['02'].income
    const updated = buildFinancialYearFixture(original, {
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
    const result = linkedMortgageProjection()

    expect(financialYearMonthValue(result, '01', 'expenses')).toBe(0)
    expect(financialYearMonthValue(result, '02', 'expenses')).toBe(500)
    expect(financialYearMonthValue(result, '03', 'expenses')).toBe(0)
    expect(financialYearValue(result, 'expenses')).toBe(500)
  })

  it('applies the mortgage calendar when the link syncs explicitly', () => {
    const result = linkedMortgageProjection({}, { mortgagePaymentSync: true })
    expect(financialYearValue(result, 'expenses')).toBe(500)
  })

  it('leaves a manually linked payment untouched even when the mortgage has an active model', () => {
    const result = linkedMortgageProjection({}, { mortgagePaymentSync: false })
    expect(financialYearMonthValue(result, '01', 'expenses')).toBe(500)
    expect(financialYearMonthValue(result, '03', 'expenses')).toBe(500)
    expect(financialYearValue(result, 'expenses')).toBe(6000)
  })

  it('leaves a payment linked to a manual mortgage untouched', () => {
    const result = linkedMortgageProjection({ valueSource: 'manual' })
    expect(financialYearValue(result, 'expenses')).toBe(6000)
  })

  it('updates a historical tracked month without changing its stored estimates', () => {
    const original = projection()
    original.months['10'].positionStatus = 'closed'
    const updated = applyTrackingMonth(original, '10', {
      entries: [{ itemId: 'groceries', amount: 437, ownership }],
      reconciliation: { groceries: { decision: 'tracked' } },
    }, ['groceries'])

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 437,
    })
    expect(updated.months['10'].positionStatus).toBe('closed')
    expect(financialYearValue(updated, 'expenses')).toBe(5937)
    expect(
      updated.months['10'].expenses.categories.food.subcategories.groceries.items.groceries.actual,
    ).toBe(437)
    expect(financialYearValue(original, 'expenses')).toBe(6000)
    expect(updated.schemaVersion).toBe(2)
  })

  it('adds tracked actuals to the planned amount for a combined month', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      entries: [{ itemId: 'groceries', amount: 437, ownership }],
      reconciliation: { groceries: { decision: 'combined' } },
    }, ['groceries'])

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 937,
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
      entries: [{ itemId: 'groceries', amount: 437, ownership }],
    }, ['groceries'])

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      estimated: 500,
      actual: 437,
      effective: 500,
      actualMemberValues: { 'member-a': 437 },
    })
    expect(financialYearValue(updated, 'expenses')).toBe(6000)
  })

  it('treats a tracked decision without entries as explicit zero', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      entries: [],
      reconciliation: { groceries: { decision: 'tracked' } },
    }, ['groceries'])

    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({
      actual: 0,
      effective: 0,
    })
    expect(
      updated.months['10'].expenses.categories.food.subcategories.groceries.items.groceries.source,
    ).toBe('tracked')
  })

  it('reconciles each item independently without replacing an untracked sibling', () => {
    const original = buildCompleteProjection({
      year: 2026,
      config: { expenses: { categories: { transportation: { enabled: true } } } },
      expenses: [
        {
          id: 'car-1',
          categoryId: 'transportation',
          subcategoryId: 'fuel_charging',
          itemName: 'Car 1',
          notes: '',
          estimate: { amount: 120, frequency: 'monthly' },
          ownership,
        },
        {
          id: 'car-2',
          categoryId: 'transportation',
          subcategoryId: 'fuel_charging',
          itemName: 'Car 2',
          notes: '',
          estimate: { amount: 80, frequency: 'monthly' },
          ownership,
        },
      ],
    })
    const updated = applyTrackingMonth(original, '10', {
      entries: [{ itemId: 'car-1', amount: 135, ownership }],
      reconciliation: {
        'car-1': { decision: 'tracked' },
        'car-2': { decision: 'model' },
      },
    }, ['car-1', 'car-2'])

    const subcategory =
      updated.months['10'].expenses.categories.transportation.subcategories.fuel_charging
    expect(subcategory.effective).toBe(215)
    expect(subcategory.items['car-1']).toMatchObject({ effective: 135, source: 'tracked' })
    expect(subcategory.items['car-2']).toMatchObject({ effective: 80, source: 'model' })
  })


  it('uses the same item reconciliation in full builds and Tracker updates with different owners', () => {
    const expense = { id: 'groceries', categoryId: 'food', subcategoryId: 'groceries', itemName: 'Food', notes: '', estimate: { amount: 120, frequency: 'monthly' }, ownership }
    const tracking = {
      entries: [{ itemId: 'groceries', amount: 135, ownership: { mode: 'single', shares: [{ memberId: 'member-b', percentage: 100 }] } }],
      reconciliation: { groceries: { decision: 'combined' } },
    }
    const input = { year: 2026, sections: ['expenses'], config: { expenses: { categories: { food: { enabled: true } } } }, expenses: [expense] }
    const full = buildFinancialYearFixture({}, { ...input, trackingMonths: { '2026-10': tracking } })
    const incremental = applyTrackingMonth(buildFinancialYearFixture({}, input), '10', tracking, ['groceries'])
    expect(incremental.months['10']).toEqual(full.months['10'])
    expect(full.months['10'].expenses.categories.food.subcategories.groceries.memberValues).toEqual({ 'member-a': 120, 'member-b': 135 })
  })

  it('keeps applying zero when deleting the last entry of a tracked decision', () => {
    const updated = applyTrackingMonth(projection(), '10', {
      entries: [], reconciliation: { groceries: { decision: 'tracked' } },
    }, ['groceries'])
    expect(updated.months['10'].expenses.categories.food.subcategories.groceries).toMatchObject({ estimated: 500, actual: 0, effective: 0 })
  })
  it('requires the explicit affected items of a Tracker correction', () => {
    const tracking = { entries: [], reconciliation: {} }
    expect(() => applyTrackingMonth(projection(), '10', tracking)).toThrow('Affected expense item IDs')
    expect(() => applyTrackingMonth(projection(), '10', tracking, [])).toThrow('At least one')
    expect(() => applyTrackingMonth(projection(), '10', tracking, ['missing'])).toThrow('unknown item')
    expect(() => applyTrackingMonth({ months: {} }, '10', tracking, ['groceries'])).toThrow('must exist')
  })

  it('does not reinterpret a past month with an item that no longer has tracking records', () => {
    const original = siblingProjection()
    // car-2 holds a consolidated value whose Tracker records were later removed.
    const items = original.months['03'].expenses.categories.transportation.subcategories.fuel_charging.items
    items['car-2'] = { ...items['car-2'], actual: 95, effective: 95, source: 'tracked', actualMemberValues: { 'member-a': 95 }, memberValues: { 'member-a': 95 } }
    const updated = applyTrackingMonth(original, '03', {
      entries: [{ itemId: 'car-1', amount: 135, ownership }],
      reconciliation: { 'car-1': { decision: 'tracked' } },
    }, ['car-1'])
    const subcategory = updated.months['03'].expenses.categories.transportation.subcategories.fuel_charging
    expect(subcategory.items['car-2']).toEqual(items['car-2'])
    expect(subcategory.items['car-1']).toMatchObject({ estimated: 120, actual: 135, effective: 135, source: 'tracked' })
    expect(subcategory).toMatchObject({
      estimated: 200, actual: 230, effective: 230,
      memberValues: { 'member-a': 230 }, actualMemberValues: { 'member-a': 230 },
      estimatedMemberValues: { 'member-a': 200 },
    })
  })

  it('preserves positions, income, metadata and other months during a correction', () => {
    const original = projection()
    original.months['10'].positionStatus = 'closed'
    original.months['10'].positionAsOf = '2026-10-31'
    const updated = applyTrackingMonth(original, '10', {
      entries: [{ itemId: 'groceries', amount: 437, ownership }],
      reconciliation: { groceries: { decision: 'tracked' } },
    }, ['groceries'])
    for (const field of ['assets', 'liabilities', 'income', 'positionStatus', 'positionAsOf']) {
      expect(updated.months['10'][field]).toEqual(original.months['10'][field])
    }
    for (const month of Object.keys(original.months).filter((month) => month !== '10')) {
      expect(updated.months[month]).toEqual(original.months[month])
    }
  })


})

function carExpense(id, amount) {
  return {
    id, categoryId: 'transportation', subcategoryId: 'fuel_charging', itemName: id, notes: '',
    estimate: { amount, frequency: 'monthly' }, ownership,
  }
}

function siblingProjection() {
  return buildFinancialYearFixture({}, {
    year: 2026, sections: ['expenses'],
    config: { expenses: { categories: { transportation: { enabled: true } } } },
    expenses: [carExpense('car-1', 120), carExpense('car-2', 80)],
  })
}

function linkedMortgageProjection(liabilityOverrides = {}, expenseOverrides = {}) {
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
          valueSource: 'model',
          ownership,
          ...liabilityOverrides,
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
          mortgagePaymentSync: true,
          ownership,
          ...expenseOverrides,
        },
      ],
    })

  return result
}
