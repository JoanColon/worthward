import { describe, expect, it } from 'vitest'
import { buildMonthlyExpenseSchedule } from '../../../functions/shared/expenses/calculations.js'
import {
  calculateExpenseBreakdown,
  expensePlanningAnnualAmount,
  expensePlanningPreviewState,
  sameExpensePreview,
} from '../../../functions/shared/expenses/planning.js'

const ownership = {
  mode: 'shared',
  shares: [
    { memberId: 'a', percentage: 60 },
    { memberId: 'b', percentage: 40 },
  ],
}
const schedule = (amount) => buildMonthlyExpenseSchedule({ amount, frequency: 'monthly' })

describe('expense planning selectors and preview', () => {
  it('scopes each month before summing so monetary rounding matches the engine', () => {
    const items = [{ monthlyAmounts: schedule(0.01), ownership }]
    expect(expensePlanningAnnualAmount(items)).toBe(0.12)
    expect(expensePlanningAnnualAmount(items, 'a')).toBe(0.12)
    expect(expensePlanningAnnualAmount(items, 'b')).toBe(0)
    expect(expensePlanningAnnualAmount(items, 'all', 6)).toBe(0.06)
  })

  it.each(['monthly', 'quarterly', 'yearly', 'irregular'])(
    'keeps the exact residual calendar and frequency metadata for %s',
    (frequency) => {
      const source = {
        estimate: { amount: 100, frequency },
        monthlyAmounts: { ...schedule(100), july: 200 },
      }
      const preview = calculateExpenseBreakdown(source, [{ monthlyAmounts: schedule(25) }])
      expect(preview.remaining).toEqual({ ...schedule(75), july: 175 })
      expect(preview.annual.remaining).toBe(1000)
      expect(preview.annual.delta).toBe(0)
      expect(preview.unclassifiedEstimate.frequency).toBe(frequency)
      expect(preview.unclassifiedEstimate.amount).toBe(
        { monthly: 83.33, quarterly: 250, yearly: 1000, irregular: 1000 }[frequency],
      )
    },
  )

  it('ignores audit metadata and map order, not changes to financial or descriptive inputs', () => {
    const config = { categories: { food: { enabled: true } } }
    const first = expensePlanningPreviewState(
      [{ id: 'item', notes: 'original', updatedAt: 1 }],
      config,
    )
    const reordered = expensePlanningPreviewState(
      [{ updatedAt: 2, notes: 'original', id: 'item' }],
      config,
    )
    expect(sameExpensePreview(first, reordered)).toBe(true)
    expect(
      sameExpensePreview(
        first,
        expensePlanningPreviewState([{ id: 'item', notes: 'changed' }], config),
      ),
    ).toBe(false)
  })
})
