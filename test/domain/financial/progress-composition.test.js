import { buildFinancialYearFixture } from '../../support/financial-year-fixture.js'
import { describe, expect, it } from 'vitest'
import { applyTrackingMonth } from '../../../functions/features/financial-years/projection.js'
import {
  buildAnnualPlan,
  composeCurrentYear,
} from '../../../functions/shared/positions/annual-plan.js'
import {
  financialYearFlowValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import {
  buildMonthlyFlowSeries,
  buildProgressSeries,
  isIncompleteYear,
} from '@/domain/financial/history'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const model = {
  year: 2026,
  asOfDate: '2026-10-15',
  config: {
    assets: { categories: { cash: { enabled: true } } },
    liabilities: { categories: {} },
    income: { categories: {} },
    expenses: { categories: { food: { enabled: true } } },
  },
  assets: [
    {
      id: 'account',
      categoryId: 'cash',
      subcategoryId: 'current_account',
      itemName: 'Account',
      currentValue: 1000,
      ownership,
    },
  ],
  liabilities: [],
  income: [],
  expenses: [
    {
      id: 'groceries',
      categoryId: 'food',
      subcategoryId: 'groceries',
      itemName: 'Groceries',
      estimate: { amount: 500, frequency: 'monthly' },
      necessity: 'lifestyle',
      ownership,
    },
  ],
}

function recordedYear(decision, entries = [{ itemId: 'groceries', amount: 437, ownership }]) {
  const persisted = buildFinancialYearFixture(
    {},
    { ...model, sections: ['assets', 'liabilities', 'income', 'expenses'], trackingMonths: {} },
  )
  // Months through September were closed by the backend; October is the open month.
  for (const [key, month] of Object.entries(persisted.months)) {
    if (key < '10') month.positionStatus = 'closed'
    if (key === '10') month.positionStatus = 'current'
  }
  return applyTrackingMonth(
    persisted,
    '10',
    { entries, ...(decision ? { reconciliation: { groceries: { decision } } } : {}) },
    ['groceries'],
  )
}

describe('Progress current year composition', () => {
  const plan = buildAnnualPlan(model)

  it.each([
    ['Use model', undefined, 500],
    ['Use tracked', 'tracked', 437],
    ['Add both', 'combined', 937],
  ])('takes the open month effective value of %s from the record', (_name, decision, expected) => {
    const composed = composeCurrentYear({ recorded: recordedYear(decision), plan, month: '10' })

    expect(financialYearMonthValue(composed, '10', 'expenses')).toBe(expected)
    expect(financialYearMonthValue(composed, '09', 'expenses')).toBe(500)
    expect(financialYearMonthValue(composed, '11', 'expenses')).toBe(500)
    expect(financialYearFlowValue(composed, 'expenses')).toBe(11 * 500 + expected)
  })

  it('ignores persisted future months and keeps closed months as recorded', () => {
    const recorded = recordedYear('tracked')
    recorded.months['11'] = structuredClone(recorded.months['10'])
    recorded.months['03'].expenses.categories.food.subcategories.groceries.effective = 111
    recorded.months[
      '03'
    ].expenses.categories.food.subcategories.groceries.items.groceries.effective = 111

    const composed = composeCurrentYear({ recorded, plan, month: '10' })

    expect(financialYearMonthValue(composed, '11', 'expenses')).toBe(500)
    expect(composed.months['11']).toEqual({ ...plan.months['11'], positionStatus: 'projected' })
    expect(composed.months['03']).toBe(recorded.months['03'])
  })

  it('does not invent months before the first record and still shows the open month', () => {
    const recorded = recordedYear()
    for (const month of ['01', '02', '03', '04', '05', '06', '07', '08', '09']) {
      delete recorded.months[month]
    }
    const composed = composeCurrentYear({ recorded, plan, month: '10' })

    expect(Object.keys(composed.months).sort()).toEqual(['10', '11', '12'])
    expect(isIncompleteYear(composed)).toBe(true)
    const series = buildMonthlyFlowSeries([composed], { throughPeriod: '2026-12' })
    // Estimates of the remaining months are not history: they only enter annual totals.
    expect(series.map(({ period }) => period)).toEqual(['2026-10'])
  })

  it('leaves previous years untouched and derives Progress series from the composition', () => {
    const previous = { id: '2025', year: 2025, months: recordedYear().months }
    const composed = composeCurrentYear({ recorded: recordedYear('tracked'), plan, month: '10' })
    const documents = [previous, composed]

    expect(documents[0]).toBe(previous)
    const points = buildProgressSeries(documents, { throughPeriod: '2026-10' })
    expect(points.at(-1).period).toBe('2026-10')
    expect(points.at(-1).netWorth).toBe(1000)
  })
})
