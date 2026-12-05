import { describe, expect, it } from 'vitest'
import { expenseCategories } from '../../../src/config/expense-categories'
import {
  expenseTrackingCategories,
  expenseTrackingCategoryIds,
  reviewExpenseTrackingCategories,
} from '../../../src/config/expense-tracking-categories'
import {
  addTrackedItem,
  deleteTrackedItem,
  emptyExpenseTrackingMonth,
  normalizeTrackingMonth,
  setItemTrackingDecision,
  trackingTotal,
  updateTrackedItem,
} from '../../../src/domain/financial/expense-tracking'

const entry = (id, itemId, amount) => ({
  id,
  itemId,
  amount,
  notes: '',
  ownership: { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] },
})

describe('canonical expense tracking month', () => {
  it('makes every configured expense suggestion available for tracking', () => {
    expect(expenseTrackingCategoryIds).toEqual(
      expenseCategories.flatMap(({ suggestions }) => suggestions.map(({ id }) => id)),
    )
    expect(expenseTrackingCategories).toHaveLength(expenseTrackingCategoryIds.length)
  })

  it('keeps one category-specific Other suggestion at the end of each category', () => {
    for (const category of expenseCategories) {
      const other = category.suggestions.filter(
        ({ nameKey }) => nameKey === 'expenses.suggestions.other',
      )
      expect(other).toHaveLength(1)
      expect(category.suggestions.at(-1)).toEqual(other[0])
    }
  })

  it('creates only the canonical persisted fields', () => {
    expect(emptyExpenseTrackingMonth()).toEqual({
      schemaVersion: 2,
      entries: [],
      reconciliation: {},
    })
  })

  it('adds, edits and deletes flat entries while deriving totals', () => {
    let month = addTrackedItem(emptyExpenseTrackingMonth(), entry('a', 'groceries', 10.2))
    month = addTrackedItem(month, entry('b', 'coffee', 4.35))
    month = updateTrackedItem(month, 'a', { amount: 7.25 })
    expect(trackingTotal(month.entries)).toBe(11.6)
    month = deleteTrackedItem(month, 'b')
    expect(month.entries).toEqual([expect.objectContaining({ id: 'a', amount: 7.25 })])
  })

  it('stores model, tracked and combined as explicit reviewed item decisions', () => {
    let month = emptyExpenseTrackingMonth()
    for (const decision of ['model', 'tracked', 'combined']) {
      month = setItemTrackingDecision(month, decision, decision, {
        reviewedAt: 'timestamp',
        reviewedBy: 'member-a',
      })
    }
    expect(month.reconciliation).toEqual({
      model: {
        decision: 'model',
        status: 'reviewed',
        reviewedAt: 'timestamp',
        reviewedBy: 'member-a',
      },
      tracked: expect.objectContaining({ decision: 'tracked', status: 'reviewed' }),
      combined: expect.objectContaining({ decision: 'combined', status: 'reviewed' }),
    })
  })

  it('keeps the previous decision and marks it pending after add, edit and delete', () => {
    let month = setItemTrackingDecision(emptyExpenseTrackingMonth(), 'groceries', 'tracked')
    month = addTrackedItem(month, entry('a', 'groceries', 10))
    expect(month.reconciliation.groceries).toMatchObject({ decision: 'tracked', status: 'pending' })
    month = setItemTrackingDecision(month, 'groceries', 'combined')
    month = updateTrackedItem(month, 'a', { amount: 12 })
    expect(month.reconciliation.groceries).toMatchObject({
      decision: 'combined',
      status: 'pending',
    })
    month = setItemTrackingDecision(month, 'groceries', 'model')
    month = deleteTrackedItem(month, 'a')
    expect(month.reconciliation.groceries).toMatchObject({ decision: 'model', status: 'pending' })
  })

  it('does not allow a historical entry to change item identity', () => {
    const month = addTrackedItem(emptyExpenseTrackingMonth(), entry('a', 'groceries', 10))
    expect(() => updateTrackedItem(month, 'a', { itemId: 'restaurants' })).toThrow(
      'cannot change its item',
    )
  })

  it('rejects missing entries and unsupported schemas', () => {
    expect(() => updateTrackedItem(emptyExpenseTrackingMonth(), 'missing', {})).toThrow()
    expect(() => deleteTrackedItem(emptyExpenseTrackingMonth(), 'missing')).toThrow()
    expect(() => normalizeTrackingMonth({ schemaVersion: 1 })).toThrow(
      'Unsupported expense tracking schema',
    )
  })

  it('normalizes only canonical reconciliation state', () => {
    expect(
      normalizeTrackingMonth({
        schemaVersion: 2,
        entries: [],
        reconciliation: { groceries: { decision: 'tracked', status: 'reviewed' } },
      }),
    ).toEqual({
      schemaVersion: 2,
      entries: [],
      reconciliation: { groceries: { decision: 'tracked', status: 'reviewed' } },
    })
    expect(() =>
      normalizeTrackingMonth({
        schemaVersion: 2,
        entries: [],
        reconciliation: { groceries: { decision: 'tracked' } },
      }),
    ).toThrow('review status')
  })

  it('keeps historical categories visible by resolving entry and decision item IDs', () => {
    const categories = reviewExpenseTrackingCategories(
      ['groceries'],
      {
        entries: [entry('a', 'insurance-item', 80)],
        reconciliation: {
          'archived-item': { decision: 'tracked', status: 'reviewed' },
        },
      },
      { 'insurance-item': 'health_insurance', 'archived-item': 'health_insurance' },
    )
    expect(categories.map(({ id }) => id)).toEqual(['groceries', 'health_insurance'])
  })
})
