import { describe, expect, it } from 'vitest'
import {
  expenseReviewPreview,
  expenseReviewState,
} from '../../../functions/shared/expenses/review.js'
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
const config = { categories: { food: { enabled: true } } }
const entry = { id: 'entry', itemId: 'one', amount: 25, ownership }

describe('Tracker daily UX contracts', () => {
  it('compares the same item universe and includes inactive history', () => {
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [{ ...model, archived: true }],
        config,
        enabledSubcategories: [],
        entries: [entry],
      }),
    ).toMatchObject({ recorded: 25, estimated: 100, difference: 75, incomplete: false })
    expect(
      expenseTrackerSummary({
        financialMonth: snapshot(),
        modelItems: [model],
        config,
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
        config,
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
        config,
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
        config,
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
        config,
        enabledSubcategories: ['groceries'],
        entries: [entry],
      }),
    ).toMatchObject({ incomplete: true, difference: null })
  })
  it('allows simple totals, detailed items and Unclassified but not archived or disabled items', () => {
    const config = { categories: { food: { enabled: true } } }
    expect(isExpenseTrackingEligible(model, config)).toBe(true)
    for (const extra of [
      { entryMode: 'simple' },
      { isUnclassified: true, subcategoryId: 'food_unclassified' },
      { isUnclassified: true, entryMode: 'detailed', estimate: { amount: 0 }, monthlyAmounts: {} },
    ])
      expect(isExpenseTrackingEligible({ ...model, ...extra }, config)).toBe(true)
    expect(isExpenseTrackingEligible({ ...model, archived: true }, config)).toBe(false)
    expect(isExpenseTrackingEligible(model, {})).toBe(false)
    expect(isExpenseTrackingEligible(null, config)).toBe(false)
  })
  it('summarizes simple totals and zero-budget Unclassified with the shared eligibility', () => {
    const month = {
      expenses: {
        categories: {
          food: {
            subcategories: {
              food_unclassified: {
                items: {
                  simple: { estimated: 300, estimatedMemberValues: { a: 180, b: 120 } },
                  empty: { estimated: 0, estimatedMemberValues: { a: 0, b: 0 } },
                },
              },
            },
          },
        },
      },
    }
    const modelItems = [
      { id: 'simple', categoryId: 'food', subcategoryId: 'food_unclassified', entryMode: 'simple' },
      {
        id: 'empty',
        categoryId: 'food',
        subcategoryId: 'food_unclassified',
        entryMode: 'detailed',
        isUnclassified: true,
      },
    ]
    expect(
      expenseTrackerSummary({
        financialMonth: month,
        modelItems,
        config,
        enabledSubcategories: ['food_unclassified'],
        entries: [],
      }),
    ).toMatchObject({ estimated: 300, itemCount: 2 })
    expect(
      expenseTrackerSummary({
        financialMonth: month,
        modelItems,
        config,
        enabledSubcategories: [],
        entries: [],
      }).itemCount,
    ).toBe(0)
    expect(
      expenseTrackerSummary({
        financialMonth: month,
        modelItems,
        config,
        enabledSubcategories: [],
        entries: [{ id: 'e', itemId: 'empty', amount: 150, ownership }],
      }),
    ).toMatchObject({ recorded: 150, estimated: 0, difference: -150, itemCount: 1 })
  })
  it('applies Tracked with zero records after a breakdown, keeping the Unclassified record as effective', () => {
    const item = (estimated) => ({
      estimated,
      estimatedMemberValues: { a: estimated },
      necessity: 'essential',
    })
    const financialMonth = {
      expenses: {
        categories: {
          food: {
            subcategories: {
              groceries: { items: { b: { itemName: 'Groceries', ...item(300) } } },
              restaurants_takeaway: { items: { c: { itemName: 'Restaurants', ...item(100) } } },
              food_unclassified: {
                items: { a: { itemName: 'expenses.categories.food.name', ...item(100) } },
              },
            },
          },
        },
      },
    }
    const modelItems = [
      {
        id: 'a',
        categoryId: 'food',
        subcategoryId: 'food_unclassified',
        entryMode: 'detailed',
        isUnclassified: true,
      },
      { id: 'b', categoryId: 'food', subcategoryId: 'groceries', entryMode: 'detailed' },
      { id: 'c', categoryId: 'food', subcategoryId: 'restaurants_takeaway', entryMode: 'detailed' },
    ]
    const trackingMonth = {
      entries: [{ id: 'e', itemId: 'a', amount: 150, date: '2026-07-01', ownership }],
      reconciliation: {},
    }
    // New subcategories are not tracked: only Unclassified takes part until the user enables them.
    const state = expenseReviewState({
      financialMonth,
      trackingMonth,
      modelItems,
      config,
      enabledSubcategories: ['food_unclassified'],
    })
    expect(state.relevantIds).toEqual(['a'])
    const decisions = { a: 'tracked', b: 'tracked', c: 'tracked' }
    const enabled = expenseReviewState({
      financialMonth,
      trackingMonth,
      modelItems,
      config,
      enabledSubcategories: ['food_unclassified', 'groceries', 'restaurants_takeaway'],
    })
    const preview = expenseReviewPreview(enabled, decisions)
    const byId = Object.fromEntries(preview.items.map((entry) => [entry.id, entry]))
    expect([byId.b.preview, byId.c.preview, byId.a.preview]).toEqual([0, 0, 150])
    expect(preview.preview).toBe(150)
    expect(preview.estimated).toBe(500)
  })
  it('seeds dates within the selected period and rejects impossible calendar dates', () => {
    expect(trackingEntryDate('2026-03', new Date('2026-04-10T12:00:00Z'))).toBe('2026-03-01')
    expect(trackingEntryDate('2026-04', new Date('2026-04-10T12:00:00Z'))).toBe('2026-04-10')
    expect(validTrackingEntryDate('2026-02-30', '2026-02')).toBe(false)
    expect(validTrackingEntryDate('2026-03-01', '2026-02')).toBe(false)
    expect(validTrackingEntryDate('2028-02-29', '2028-02')).toBe(true)
  })
})
