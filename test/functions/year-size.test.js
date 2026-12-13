import { describe, expect, it } from 'vitest'
import {
  FINANCIAL_YEAR_PROJECTED_LIMIT_BYTES,
  financialYearGrowthExceedsLimit,
  firestoreValueBytes,
  projectedFinancialYearBytes,
} from '../../functions/shared/positions/year-size.js'
import {
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from '../../functions/shared/positions/month-builders.js'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const ownership = {
  mode: 'shared',
  shares: [
    { memberId: 'u'.padEnd(28, 'a'), percentage: 50 },
    { memberId: 'v'.padEnd(28, 'b'), percentage: 50 },
  ],
}

function monthWithExpenses(count) {
  const expenses = Array.from({ length: count }, (_, index) => ({
    id: `expense-${index}`.padEnd(20, 'x'),
    categoryId: 'food',
    subcategoryId: `sub${index % 4}`,
    itemName: `Expense number ${index}`,
    notes: '',
    necessity: 'essential',
    ownership,
    monthlyAmounts: Object.fromEntries(MONTHS.map((month) => [month, 100])),
    estimate: { frequency: 'monthly', amount: 100 },
  }))
  return {
    positionStatus: 'current',
    assets: buildPositionMonth({}, [], 'currentValue'),
    liabilities: buildPositionMonth({}, [], 'balance'),
    income: buildIncomeMonth({}, [], 0),
    expenses: buildExpenseMonth({ food: { enabled: true } }, expenses, {}, 'march', [], 2026, 2, {}),
  }
}

describe('firestoreValueBytes', () => {
  it('follows the Firestore storage rule', () => {
    expect(firestoreValueBytes({ ab: 'xyz', n: 1, ok: true, none: null })).toBe(
      (2 + 1 + 3 + 1) + (1 + 1 + 8) + (2 + 1 + 1) + (4 + 1 + 1),
    )
    expect(firestoreValueBytes('é')).toBe(3)
    expect(firestoreValueBytes([1, 'a'])).toBe(8 + 2)
    expect(firestoreValueBytes({ at: new Date() })).toBe(2 + 1 + 8)
  })
})

describe('projectedFinancialYearBytes', () => {
  it('adds the remaining months at the size of the open month', () => {
    const year = { months: { '03': monthWithExpenses(10) } }
    const monthBytes = firestoreValueBytes(year.months['03'])
    expect(projectedFinancialYearBytes(year, '03')).toBe(firestoreValueBytes(year) + 9 * monthBytes)
    expect(projectedFinancialYearBytes(year, '12')).toBe(firestoreValueBytes(year))
  })

  it('stays within the documented budget for the target workspaces (2 members, up to 100 expenses)', () => {
    const projected = projectedFinancialYearBytes({ months: { '01': monthWithExpenses(100) } }, '01')
    expect(projected).toBeLessThan(FINANCIAL_YEAR_PROJECTED_LIMIT_BYTES)
  })
})

describe('financialYearGrowthExceedsLimit', () => {
  const small = { months: { '01': monthWithExpenses(5) } }
  const big = { months: { '01': monthWithExpenses(300) } }
  const bigger = { months: { '01': monthWithExpenses(310) } }

  it('refuses only operations that grow a year that is already over the limit', () => {
    expect(financialYearGrowthExceedsLimit(small, big, '01')).toBe(true)
    expect(financialYearGrowthExceedsLimit(big, bigger, '01')).toBe(true)
  })

  it('never refuses an operation that keeps or reduces the projection', () => {
    expect(financialYearGrowthExceedsLimit(big, big, '01')).toBe(false)
    expect(financialYearGrowthExceedsLimit(bigger, big, '01')).toBe(false)
    expect(financialYearGrowthExceedsLimit(small, small, '01')).toBe(false)
  })

  it('does not refuse growth that stays inside the limit', () => {
    expect(financialYearGrowthExceedsLimit(small, { months: { '01': monthWithExpenses(60) } }, '01')).toBe(false)
  })
})
