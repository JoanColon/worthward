import { describe, expect, it } from 'vitest'
import { validateExpenseFixture } from '../../functions/shared/expenses/fixture-validation.js'

const root = 'workspaces/worthward_demo'
const fixture = () => ({
  [`${root}/modelExpenses/car-1`]: { entryMode: 'detailed' },
  [`${root}/expenseTracking/2026-10`]: {
    schemaVersion: 2,
    entries: [{ id: 'entry-a', itemId: 'car-1', amount: 135 }],
    reconciliation: { 'car-1': { decision: 'tracked', status: 'reviewed' } },
  },
  [`${root}/financialYears/2026`]: { schemaVersion: 2, months: {} },
})

describe('canonical demo expense fixtures', () => {
  it('accepts a numeric zero in monthly expense snapshots', () => {
    const data = fixture()
    const snapshot = { estimated: 0 }
    data[`${root}/financialYears/2026`].months['10'] = { expenses: { categories: { transportation: { subcategories: { fuel_charging: { items: { 'car-1': snapshot } } } } } } }
    expect(() => validateExpenseFixture(data)).not.toThrow()
  })
  it('accepts a single canonical contract', () => expect(() => validateExpenseFixture(fixture())).not.toThrow())
  it('rejects orphan tracking references', () => {
    const data = fixture()
    delete data[`${root}/modelExpenses/car-1`]
    expect(() => validateExpenseFixture(data)).toThrow('Orphan')
  })
  it('rejects old tracking documents instead of converting them', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`] = { schemaVersion: 1, categories: {} }
    expect(() => validateExpenseFixture(data)).toThrow('Unsupported')
  })
  it('rejects redundant persisted totals', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`].total = 135
    expect(() => validateExpenseFixture(data)).toThrow('Derived')
  })
})
