import { describe, expect, it } from 'vitest'
import {
  expenseTrackerSummary,
  isExpenseTrackingEligible,
  trackingEntryDate,
  validTrackingEntryDate,
} from '../../../functions/shared/expenses/tracker-ux.js'

const ownership = {
  mode: 'shared',
  shares: [
    { memberId: 'a', percentage: 60 },
    { memberId: 'b', percentage: 40 },
  ],
}
const model = { id: 'one', categoryId: 'food', subcategoryId: 'groceries', entryMode: 'detailed' }
const snapshot = () => ({
  expenses: {
    categories: {
      food: {
        subcategories: {
          groceries: {
            items: {
              one: { estimated: 100, estimatedMemberValues: { a: 60, b: 40 } },
            },
          },
        },
      },
    },
  },
})
const entry = { id: 'entry', itemId: 'one', amount: 25, ownership }

describe('Tracker daily UX contracts', () => {
  it('compares the same item universe and includes inactive history', () => {
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [{ ...model, archived: true }],
        enabledSubcategories: [],
        entries: [entry],
      }),
    ).toMatchObject({ recorded: 25, estimated: 100, difference: 75, incomplete: false })
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [model],
        enabledSubcategories: [],
        entries: [],
      }).itemCount,
    ).toBe(0)
  })
  it('uses the numeric snapshot estimate even when the live model later changes', () => {
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [model],
        enabledSubcategories: ['groceries'],
        entries: [entry],
      }),
    ).toMatchObject({ incomplete: false, difference: 75 })
    const month = snapshot()
    month.expenses.categories.food.subcategories.groceries.items.one.estimated = 0
    expect(
      expenseTrackerSummary({
        financialMonth: month,
        modelItems: [model],
        enabledSubcategories: ['groceries'],
        entries: [entry],
      }),
    ).toMatchObject({ incomplete: false, difference: -25 })
  })
  it('allocates estimates and observations by their own ownership', () => {
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [model],
        enabledSubcategories: ['groceries'],
        entries: [entry],
        memberId: 'b',
      }),
    ).toMatchObject({ recorded: 10, estimated: 40, difference: 30 })
  })
  it('never presents a numeric difference for records absent from the snapshot', () => {
    expect(
      expenseTrackerSummary({
        financialMonth: null,
        modelItems: [model],
        enabledSubcategories: ['groceries'],
        entries: [entry],
      }),
    ).toMatchObject({ incomplete: true, difference: null })
  })
  it('excludes simple, residual, archived and disabled category items from new entries', () => {
    const config = { categories: { food: { enabled: true } } }
    expect(isExpenseTrackingEligible(model, config)).toBe(true)
    for (const extra of [
      { entryMode: 'simple' },
      { archived: true },
      { isRemainingEstimate: true },
    ])
      expect(isExpenseTrackingEligible({ ...model, ...extra }, config)).toBe(false)
    expect(isExpenseTrackingEligible(model, {})).toBe(false)
  })
  it('seeds dates within the selected period and rejects impossible calendar dates', () => {
    expect(trackingEntryDate('2026-03', new Date('2026-04-10T12:00:00Z'))).toBe('2026-03-01')
    expect(trackingEntryDate('2026-04', new Date('2026-04-10T12:00:00Z'))).toBe('2026-04-10')
    expect(validTrackingEntryDate('2026-02-30', '2026-02')).toBe(false)
    expect(validTrackingEntryDate('2026-03-01', '2026-02')).toBe(false)
    expect(validTrackingEntryDate('2028-02-29', '2028-02')).toBe(true)
  })
})
