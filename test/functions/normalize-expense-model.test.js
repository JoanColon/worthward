import { describe, expect, it } from 'vitest'
import { isExpenseTrackingEligible } from '../../functions/shared/expenses/tracker-ux.js'
import { contractViolations } from '../../functions/shared/expenses/contract.js'
import {
  expenseSnapshotValues,
  isPlanEmpty,
  normalizeYear,
  planWorkspace,
  projectedState,
  verify,
} from '../../functions/scripts/normalize-expense-model.mjs'

const item = (id, categoryId, subcategoryId, extra = {}) => ({
  id,
  data: {
    categoryId, subcategoryId, itemName: id, notes: '', estimate: { amount: 10, frequency: 'monthly' },
    monthlyAmounts: {}, ownership: { mode: 'single', shares: [] }, ...extra,
  },
})
const sub = (itemId, amount) => ({ estimated: amount, effective: amount, items: { [itemId]: { estimated: amount } } })
const year = (travel, education) => ({
  id: '2026',
  data: {
    months: {
      11: { expenses: { categories: { food: { subcategories: { groceries: sub('g', 300) } }, education_childcare: { subcategories: { [education]: sub('e', 0) } } } } },
      12: { expenses: { categories: { travel: { subcategories: { [travel]: sub('t', 0) } } } } },
    },
  },
})
const state = (overrides = {}) => ({
  workspaceId: 'w',
  currentPeriod: '2026-12',
  expensesConfig: { categories: { food: { enabled: true }, travel: { enabled: true }, education_childcare: { enabled: true }, other: { enabled: true } } },
  trackingConfig: { enabledSubcategories: ['fuel_charging'] },
  trackingDocuments: [],
  modelExpenses: [
    item('g', 'food', 'groceries'),
    item('d', 'food', 'restaurants_takeaway', { entryMode: 'detailed' }),
    item('t', 'travel', 'travel_other', { entryMode: 'simple' }),
    item('e', 'education_childcare', 'education_childcare_other', { entryMode: 'detailed' }),
    item('o', 'other', 'other', { entryMode: 'detailed' }),
  ],
  financialYears: [year('travel_other', 'education_childcare_other')],
  ...overrides,
})

describe('normalize-expense-model', () => {
  it('plans a missing entryMode and legacy Unclassified ids without touching valid data', () => {
    const plan = planWorkspace(state())
    expect(plan.blockers).toEqual([])
    expect(Object.fromEntries(plan.items.changes.map(({ id, changes }) => [id, changes]))).toEqual({
      g: { entryMode: 'detailed' },
      t: { subcategoryId: 'travel_unclassified' },
      e: { subcategoryId: 'education_childcare_unclassified', isUnclassified: true, unclassifiedLevel: 'category' },
    })
    expect(plan.renames.map(({ period, from, to, closed }) => [period, from, to, closed])).toEqual([
      ['2026-11', 'education_childcare_other', 'education_childcare_unclassified', true],
      ['2026-12', 'travel_other', 'travel_unclassified', false],
    ])
    expect(plan.preferences.changed).toBe(false)
  })

  it('keeps ids, fields and every snapshot value, and leaves nothing legacy', () => {
    const before = state()
    const plan = planWorkspace(before)
    const after = projectedState(before, plan)
    expect(verify(before, after)).toEqual([])
    expect(after.modelExpenses.map(({ id }) => id)).toEqual(before.modelExpenses.map(({ id }) => id))
    expect(expenseSnapshotValues(after.financialYears[0].data)).toEqual(expenseSnapshotValues(before.financialYears[0].data))
    expect(after.trackingConfig.enabledSubcategories).toEqual(['fuel_charging'])
  })

  it('does not depend on key order when a renamed subcategory sits among others', () => {
    const crowded = year('travel_other', 'education_childcare_other')
    crowded.data.months[11].expenses.categories.education_childcare.subcategories = {
      education_childcare_other: sub('e', 0),
      babysitter: sub('b', 160),
      school_education: sub('s', 0),
    }
    const before = state({ financialYears: [crowded] })
    expect(verify(before, projectedState(before, planWorkspace(before)))).toEqual([])
  })

  it('detects a changed financial value', () => {
    const before = state()
    const after = projectedState(before, planWorkspace(before))
    after.financialYears[0].data.months[11].expenses.categories.food.subcategories.groceries.estimated = 301
    expect(verify(before, after)).toEqual([expect.stringContaining('expense values changed')])
  })

  it('is idempotent', () => {
    const before = state()
    const after = projectedState(before, planWorkspace(before))
    expect(isPlanEmpty(planWorkspace(after))).toBe(true)
  })

  it('moves the subtree verbatim', () => {
    const { data } = year('travel_other', 'education_childcare_other')
    const renames = planWorkspace(state()).renames.filter(({ month }) => month === '12')
    const next = normalizeYear(data, renames)
    expect(next.months[12].expenses.categories.travel.subcategories.travel_unclassified).toEqual(
      data.months[12].expenses.categories.travel.subcategories.travel_other,
    )
    expect(data.months[12].expenses.categories.travel.subcategories.travel_other).toBeDefined()
  })

  it('renames legacy tracking preferences without duplicates', () => {
    const plan = planWorkspace(state({ trackingConfig: { enabledSubcategories: ['fuel_charging', 'travel_other', 'travel_unclassified'] } }))
    expect(plan.preferences).toMatchObject({ changed: true, after: ['fuel_charging', 'travel_unclassified'] })
  })

  it('maps remaining-estimate residuals to the canonical Unclassified flags and drops the old fields', () => {
    const before = state({
      modelExpenses: [
        item('r1', 'food', 'food_other', { entryMode: 'detailed', isRemainingEstimate: true, remainingEstimateLevel: 'category' }),
        item('r2', 'housing', 'mortgage_rent', { entryMode: 'detailed', isRemainingEstimate: true, remainingEstimateLevel: 'subcategory' }),
        item('k', 'housing', 'home_insurance', { entryMode: 'detailed' }),
      ],
      financialYears: [],
    })
    const plan = planWorkspace(before)
    expect(plan.blockers).toEqual([])
    const after = projectedState(before, plan)
    expect(after.modelExpenses.find(({ id }) => id === 'r1').data).toMatchObject({ subcategoryId: 'food_unclassified', isUnclassified: true, unclassifiedLevel: 'category' })
    expect(after.modelExpenses.find(({ id }) => id === 'r2').data).toMatchObject({ subcategoryId: 'mortgage_rent', isUnclassified: true, unclassifiedLevel: 'subcategory' })
    for (const { data } of after.modelExpenses) expect(data).not.toHaveProperty('isRemainingEstimate')
    expect(verify(before, after)).toEqual([])
  })

  it('reports contract violations that the normalization must not hide', () => {
    expect(contractViolations([
      item('a', 'food', 'food_unclassified', { entryMode: 'simple' }),
      item('b', 'food', 'groceries', { entryMode: 'detailed' }),
      item('c', 'travel', 'travel_unclassified', { entryMode: 'detailed' }),
    ])).toEqual(expect.arrayContaining([
      expect.stringContaining('food: a simple total'),
      expect.stringContaining('c: a known detailed expense'),
    ]))
  })

  it('keeps a canonical zero Unclassified usable by the current service', async () => {
    const before = state({
      modelExpenses: [item('e', 'education_childcare', 'education_childcare_other', { entryMode: 'detailed', estimate: { amount: 0, frequency: 'monthly' } })],
      financialYears: [],
    })
    const [{ data }] = projectedState(before, planWorkspace(before)).modelExpenses
    expect(isExpenseTrackingEligible({ id: 'e', ...data }, before.expensesConfig)).toBe(true)
    expect(data).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'category', subcategoryId: 'education_childcare_unclassified' })
  })

  it('blocks instead of rewriting ambiguous data', () => {
    const blocked = planWorkspace(state({
      modelExpenses: [
        item('x', 'food', 'food_other'),
        item('y', 'food', 'groceries', { entryMode: 'estimate' }),
      ],
      financialYears: [{ id: '2026', data: { months: { 12: { expenses: { categories: { travel: { subcategories: { travel_other: {}, travel_unclassified: {} } } } } } } } }],
    }))
    expect(blocked.blockers).toEqual(expect.arrayContaining([
      expect.stringContaining('is ambiguous'),
      expect.stringContaining('unsupported entryMode'),
      expect.stringContaining('already exists'),
    ]))
  })

  it('does not require archived items to be trackable', () => {
    const before = state({ modelExpenses: [item('a', 'food', 'groceries', { entryMode: 'detailed', archived: true })], financialYears: [] })
    expect(verify(before, projectedState(before, planWorkspace(before)))).toEqual([])
  })
})
