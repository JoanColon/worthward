import { describe, expect, it } from 'vitest'
import {
  expenseReviewState,
  expenseReviewPreview,
} from '../../../functions/shared/expenses/review.js'
import { sameExpensePreview } from '../../../functions/shared/expenses/planning.js'
const ownership = { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] }
function fixture() {
  const financialMonth = {
    expenses: {
      categories: {
        transportation: {
          subcategories: {
            fuel_charging: {
              items: {
                car1: {
                  itemName: 'Car 1',
                  estimated: 120,
                  estimatedMemberValues: { a: 72, b: 48 },
                },
                car2: {
                  itemName: 'Car 2',
                  estimated: 80,
                  estimatedMemberValues: { a: 80 },
                },
              },
            },
          },
        },
      },
    },
  }
  const modelItems = ['car1', 'car2'].map((id) => ({
    id,
    categoryId: 'transportation',
    subcategoryId: 'fuel_charging',
    entryMode: 'detailed',
  }))
  const trackingMonth = {
    entries: [
      {
        id: 'entry',
        itemId: 'car1',
        amount: 135,
        ownership,
        date: new Date('2026-10-10T12:00:00Z'),
      },
    ],
    reconciliation: {},
  }
  return {
    financialMonth,
    modelItems,
    trackingMonth,
    config: { categories: { transportation: { enabled: true } } },
    enabledSubcategories: ['fuel_charging'],
  }
}
describe('Monthly Review canonical adapter', () => {
  it('applies the 120/135 tracked plus 80 model reference case as 215', () => {
    const state = expenseReviewState(fixture())
    expect(expenseReviewPreview(state, { car1: 'tracked', car2: 'model' })).toMatchObject({
      estimated: 200,
      recorded: 135,
      applied: 200,
      preview: 215,
      monthlyPreview: 215,
      deltaApplied: 15,
      deltaEstimate: 15,
    })
    expect(expenseReviewPreview(state, { car1: 'combined' }).items[0].preview).toBe(255)
    expect(expenseReviewPreview(state, { car1: 'model' }).items[0].preview).toBe(120)
  })
  it('keeps no records distinct from an explicit tracked zero, and model can be selected', () => {
    const data = fixture()
    const state = expenseReviewState(data)
    const item = expenseReviewPreview(state).items[1]
    expect(item).toMatchObject({ recorded: null, savedDecision: null, decision: 'model' })
    expect(item).not.toHaveProperty('status')
    data.trackingMonth.reconciliation = { car2: { decision: 'model' } }
    expect(expenseReviewPreview(expenseReviewState(data)).items[1]).toMatchObject({
      recorded: null,
      savedDecision: 'model',
      preview: 80,
    })
    data.trackingMonth.reconciliation.car2 = { decision: 'tracked' }
    expect(expenseReviewPreview(expenseReviewState(data)).items[1]).toMatchObject({
      recorded: 0,
      preview: 0,
      savedDecision: 'tracked',
    })
  })
  it('exposes no review progress counters', () => {
    const preview = expenseReviewPreview(expenseReviewState(fixture()))
    expect(preview).not.toHaveProperty('pendingCount')
    expect(preview).not.toHaveProperty('reviewedCount')
  })
  it('keeps only the decision in the optimistic precondition', () => {
    const data = fixture()
    data.trackingMonth.reconciliation = { car1: { decision: 'combined' } }
    expect(expenseReviewState(data).reconciliation).toEqual({ car1: { decision: 'combined' } })
  })
  it('uses the original numeric snapshot amount even when a live estimate has changed', () => {
    const data = fixture()
    data.modelItems[0].estimate = { amount: 999 }
    expect(expenseReviewPreview(expenseReviewState(data))).toMatchObject({
      estimated: 200,
      deltaEstimate: 0,
    })
  })
  it('includes disabled archived history and decisions without exposing irrelevant sibling items', () => {
    const data = fixture()
    data.enabledSubcategories = []
    data.modelItems[0].archived = true
    expect(expenseReviewPreview(expenseReviewState(data)).items.map(({ id }) => id)).toEqual([
      'car1',
    ])
    data.trackingMonth.reconciliation.car2 = { decision: 'tracked' }
    expect(expenseReviewPreview(expenseReviewState(data)).items[1]).toMatchObject({
      recorded: 0,
      decision: 'tracked',
    })
  })
  it('uses separate model and entry ownership for a member preview', () => {
    const result = expenseReviewPreview(
      expenseReviewState(fixture()),
      { car1: 'tracked', car2: 'model' },
      'a',
    )
    expect(result).toMatchObject({ estimated: 152, recorded: 135, preview: 215, deltaApplied: 63 })
  })
  it('distinguishes no observations from a member share of zero', () => {
    const data = fixture()
    expect(expenseReviewPreview(expenseReviewState(data), {}, 'b').recorded).toBe(0)
    data.trackingMonth.entries = []
    expect(expenseReviewPreview(expenseReviewState(data), {}, 'b').recorded).toBeNull()
    expect(expenseReviewPreview(expenseReviewState(data), { car1: 'tracked' }, 'b')).toMatchObject({
      recorded: null,
      preview: 0,
    })
    data.trackingMonth.reconciliation.car1 = { decision: 'tracked' }
    expect(expenseReviewPreview(expenseReviewState(data), {}, 'b')).toMatchObject({
      recorded: 0,
      preview: 0,
    })
  })
  it('keeps an unrelated estimate outside the comparable summary but inside the month total', () => {
    const data = fixture()
    data.financialMonth.expenses.categories.transportation.subcategories.fuel_charging.items.other =
      {
        itemName: 'Unmonitored',
        estimated: 900,
        estimatedMemberValues: { a: 900 },
      }
    expect(expenseReviewPreview(expenseReviewState(data), { car1: 'tracked' })).toMatchObject({
      estimated: 200,
      applied: 200,
      preview: 215,
      monthlyPreview: 1115,
      deltaApplied: 15,
      deltaEstimate: 15,
    })
  })
  it('compares transport-safe inputs and invalidates changes to records, estimates, choices and eligibility', () => {
    const data = fixture()
    const expected = expenseReviewState(data)
    expect(sameExpensePreview(expected, expenseReviewState(structuredClone(data)))).toBe(true)
    data.trackingMonth.entries[0].notes = 'changed'
    expect(sameExpensePreview(expected, expenseReviewState(data))).toBe(false)
    delete data.trackingMonth.entries[0].notes
    data.financialMonth.expenses.categories.transportation.subcategories.fuel_charging.items.car1.estimated = 150
    expect(sameExpensePreview(expected, expenseReviewState(data))).toBe(false)
  })
  it('builds the same precondition when client and backend load tracking preferences differently', () => {
    const data = fixture()
    const expected = expenseReviewState(data)
    // Unknown, duplicated or reordered enabled subcategories do not take part in the summary.
    data.enabledSubcategories = ['unknown_subcategory', 'fuel_charging', 'fuel_charging']
    // Model items outside the month snapshot and irrelevant ineligible items are not compared.
    data.modelItems.push(
      { id: 'orphan', categoryId: 'food', subcategoryId: 'groceries', entryMode: 'detailed' },
      {
        id: 'archived',
        categoryId: 'transportation',
        subcategoryId: 'fuel_charging',
        archived: true,
      },
    )
    expect(sameExpensePreview(expected, expenseReviewState(data))).toBe(true)
  })
  it('still invalidates the precondition when eligibility changes who takes part', () => {
    const data = fixture()
    const expected = expenseReviewState(data)
    data.enabledSubcategories = []
    expect(sameExpensePreview(expected, expenseReviewState(data))).toBe(false)
  })
})
