import { describe, expect, it } from 'vitest'
import {
  expenseCategories,
  unclassifiedSubcategoryId,
} from '../../../src/config/expense-categories'
import {
  expenseTrackingCategories,
  expenseTrackingCategoryIds,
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

  it('keeps one category-specific Unclassified suggestion at the end of each category', () => {
    for (const category of expenseCategories) {
      const unclassified = category.suggestions.filter(
        ({ nameKey }) => nameKey === 'expenses.suggestions.unclassified',
      )
      expect(unclassified).toHaveLength(1)
      expect(unclassified[0].id).toBe(unclassifiedSubcategoryId(category.id))
      expect(category.suggestions.at(-1)).toEqual(unclassified[0])
    }
  })

  it('keeps the Other category with its own Other subcategory plus Unclassified', () => {
    const other = expenseCategories.find(({ id }) => id === 'other')
    expect(other.suggestions.map(({ id }) => id)).toEqual(['other', 'other_unclassified'])
    expect(JSON.stringify(expenseCategories)).not.toMatch(/_other"/)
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

  it('stores model, tracked and combined as the persisted source selection only', () => {
    let month = emptyExpenseTrackingMonth()
    for (const decision of ['model', 'tracked', 'combined']) {
      month = setItemTrackingDecision(month, decision, decision)
    }
    expect(month.reconciliation).toEqual({
      model: { decision: 'model' },
      tracked: { decision: 'tracked' },
      combined: { decision: 'combined' },
    })
    expect(() => setItemTrackingDecision(month, 'groceries', 'reviewed')).toThrow()
  })

  it('keeps the selected decision unchanged after add, edit and delete', () => {
    for (const decision of ['model', 'tracked', 'combined']) {
      let month = setItemTrackingDecision(emptyExpenseTrackingMonth(), 'groceries', decision)
      month = addTrackedItem(month, entry('a', 'groceries', 10))
      expect(month.reconciliation.groceries).toEqual({ decision })
      month = updateTrackedItem(month, 'a', { amount: 12 })
      expect(month.reconciliation.groceries).toEqual({ decision })
      month = deleteTrackedItem(month, 'a')
      expect(month.reconciliation.groceries).toEqual({ decision })
    }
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

  it('normalizes reconciliation to the decision alone', () => {
    expect(
      normalizeTrackingMonth({
        schemaVersion: 2,
        entries: [],
        reconciliation: { groceries: { decision: 'tracked' } },
      }),
    ).toEqual({
      schemaVersion: 2,
      entries: [],
      reconciliation: { groceries: { decision: 'tracked' } },
    })
    expect(() =>
      normalizeTrackingMonth({
        schemaVersion: 2,
        entries: [],
        reconciliation: { groceries: {} },
      }),
    ).toThrow('Invalid expense tracking reconciliation')
  })
})
