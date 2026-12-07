import { describe, expect, it } from 'vitest'
import { updateFinancialYearProjection } from '../../functions/features/financial-years/projection.js'
import {
  cleanFinancialYear,
  isPlanEmpty,
  planWorkspace,
} from '../../functions/scripts/reset-expense-tracker.mjs'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const expense = (id, amount) => ({
  id,
  categoryId: 'transportation',
  subcategoryId: 'fuel_charging',
  itemName: id,
  notes: '',
  estimate: { amount, frequency: 'monthly' },
  ownership,
  entryMode: 'detailed',
})

function trackedYear() {
  const trackingMonths = {
    '2026-03': {
      schemaVersion: 2,
      entries: [{ id: 'e1', itemId: 'a', amount: 30, ownership }],
      reconciliation: { a: { decision: 'tracked' }, b: { decision: 'tracked' } },
    },
  }
  const source = {
    year: 2026,
    config: { expenses: { categories: { transportation: { enabled: true } } } },
    expenses: [expense('a', 100), expense('b', 50)],
    sections: ['expenses'],
  }
  return {
    tracked: updateFinancialYearProjection({}, { ...source, trackingMonths }),
    clean: updateFinancialYearProjection({}, source),
  }
}

const state = (financialYears, overrides = {}) => ({
  workspaceId: 'ws',
  workspace: { name: 'x' },
  collections: ['financialYears', 'expenseTracking'],
  trackingTree: [],
  trackingConfig: null,
  financialYears,
  modelExpenses: [],
  modelConfigDocs: [],
  currentPeriod: '2026-12',
  ...overrides,
})

describe('expense tracker reset planning', () => {
  it('resets tracker-derived values to Planning through the canonical projection', () => {
    const { tracked, clean } = trackedYear()
    const plan = planWorkspace(state([{ id: '2026', data: tracked }]))
    expect(plan.financialYearUpdates).toEqual([
      { year: '2026', months: [{ month: '03', period: '2026-03', items: 2, closed: true }] },
    ])
    expect(plan.closedPeriodModifications).toEqual(['2026-03'])
    const cleaned = cleanFinancialYear(tracked, plan.financialYearUpdates[0])
    expect(clean.months['03'].expenses.categories.transportation.subcategories.fuel_charging.estimated).toBe(150)
    expect(cleaned.months['03']).toEqual(clean.months['03'])
    expect(isPlanEmpty(planWorkspace(state([{ id: '2026', data: cleaned }])))).toBe(true)
  })

  it('counts tracker records, orphans and distinguishes Planning legacy data', () => {
    const plan = planWorkspace(
      state([], {
        trackingConfig: { enabledSubcategories: ['food_other', 'other'] },
        collections: ['expensesSummary', 'mystery'],
        trackingTree: [
          { path: 'workspaces/ws/expenseTracking/2026-03', exists: true, data: { schemaVersion: 2, entries: [{ itemId: 'a' }], reconciliation: { a: { decision: 'tracked' }, b: { decision: 'tracked' } } } },
          { path: 'workspaces/ws/expenseTracking/2026-04', exists: false },
          { path: 'workspaces/ws/expenseTracking/2026-04/sub/x', exists: true, data: {} },
        ],
        modelExpenses: [
          { id: 'x', data: { isRemainingEstimate: true, subcategoryId: 'food_other' } },
          { id: 'y', data: { subcategoryId: 'other' } },
        ],
      }),
    )
    expect(plan.tracker).toMatchObject({ entries: 1, decisions: 2, explicitZeroConfirmations: 1, legacyEnabledSubcategories: ['food_other'] })
    expect(plan.orphans.missingParentDocuments).toEqual(['workspaces/ws/expenseTracking/2026-04'])
    expect(plan.orphans.nestedDocuments).toHaveLength(1)
    expect(plan.orphans.collections).toEqual(['expensesSummary'])
    expect(plan.unknownCollections).toEqual(['mystery'])
    expect(plan.planningLegacy.modelExpenses).toEqual([{ id: 'x', fields: ['isRemainingEstimate'], subcategoryId: 'food_other' }])
  })

  it('is idempotent on a clean workspace', () => {
    const { clean } = trackedYear()
    expect(isPlanEmpty(planWorkspace(state([{ id: '2026', data: clean }])))).toBe(true)
  })
})
