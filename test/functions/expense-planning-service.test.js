import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mutateFinancialModel, financialModelMutationInput } from '../../functions/features/financial-model/service.js'
import { financialYearMonthValue } from '../../functions/shared/positions/annual-projection.js'
import { updateFinancialYearProjection } from '../../functions/features/financial-years/projection.js'
import { expensePlanningPreviewState, isExhaustedRemainingEstimate } from '../../functions/shared/expenses/planning.js'
import { buildMonthlyExpenseSchedule } from '../../functions/shared/expenses/calculations.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const shared = { mode: 'shared', shares: [{ memberId: 'member-a', percentage: 60 }, { memberId: 'member-b', percentage: 40 }] }
const item = (id = 'original', amount = 450, extra = {}) => ({
  id, categoryId: 'food', subcategoryId: 'food_other', itemName: 'Food', notes: 'Keep my notes',
  estimate: { amount, frequency: 'monthly' }, monthlyAmounts: buildMonthlyExpenseSchedule({ amount, frequency: 'monthly' }),
  variability: 'variable', recurrence: 'recurring', necessity: 'essential', ownership,
  entryMode: 'simple', estimateStatus: 'known', liabilityId: null, ...extra,
})
const known = (amount = 120, extra = {}) => {
  const result = item('unused', amount, { subcategoryId: 'restaurants_takeaway', itemName: 'Restaurants', entryMode: 'detailed', ...extra })
  delete result.id
  return result
}

describe('expense planning transaction', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-07-15T12:00:00Z')) })
  afterEach(() => vi.useRealTimers())

  it('forwards planning input without adding a persisted preview version', () => {
    expect(financialModelMutationInput({ workspaceId: ' w ', operation: 'setupExpenses', planning: { estimates: [] } }, 'member-a')).toMatchObject({ workspaceId: 'w', planning: { estimates: [] } })
  })

  it('creates only supplied categories, including explicit zero, atomically with configuration and projection', async () => {
    const db = fixture([], { setup: false })
    const result = await db.mutate('setupExpenses', { estimates: [{ categoryId: 'food', amount: 450, itemName: 'Food' }, { categoryId: 'housing', amount: 0, itemName: 'Housing' }] })
    expect(result.expenses).toHaveLength(2)
    expect(result.config.setupCompleted).toBe(true)
    expect(result.config.categories.utilities).toBeUndefined()
    expect(result.expenses.find((expense) => expense.categoryId === 'housing')).toMatchObject({ estimateStatus: 'known', estimate: { amount: 0 } })
    expect(db.commits).toHaveLength(1)
    expect(db.commits[0]).toHaveLength(4)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(450)
  })

  it.each([[], [{ categoryId: 'food', amount: '', itemName: 'Food' }], [{ categoryId: 'food', amount: null, itemName: 'Food' }], [{ categoryId: 'food', amount: -1, itemName: 'Food' }]])('does not complete an empty or invalid onboarding: %j', async (estimates) => {
    const db = fixture([], { setup: false })
    await expect(db.mutate('setupExpenses', { estimates })).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
    expect(db.config().setupCompleted).toBe(false)
  })

  it('prevents repeated onboarding and duplicate categories; adding a category preserves the existing plan', async () => {
    const db = fixture([item()])
    await expect(db.mutate('setupExpenses', { estimates: [{ categoryId: 'housing', amount: 0, itemName: 'Housing' }] })).rejects.toThrow('already')
    await expect(db.mutate('addExpenseCategory', { estimates: [{ categoryId: 'food', amount: 0, itemName: 'Food' }] })).rejects.toThrow('already')
    await db.mutate('addExpenseCategory', { estimates: [{ categoryId: 'housing', amount: 0, itemName: 'Housing' }] })
    expect(db.expenses().find((expense) => expense.id === 'original')).toEqual(item())
  })

  it('breaks down partially then continues, keeping identity, notes, properties, ownership and ordinary Other', async () => {
    const source = item('original', 450, { ownership: shared })
    const ordinary = item('ordinary', 25, { entryMode: 'detailed' })
    // A residual may coexist with ordinary Other; simple categories start alone.
    const db = fixture([source])
    const result = await db.breakdown([known(120, { ownership: shared })])
    const residual = result.expenses.find((expense) => expense.id === 'original')
    expect(residual).toMatchObject({ notes: source.notes, ownership: shared, necessity: 'essential', variability: 'variable', recurrence: 'recurring', estimate: { amount: 330 }, monthlyAmounts: { july: 330 }, isRemainingEstimate: true, subcategoryId: 'food_other' })
    db.putItem(ordinary)
    const second = await db.breakdown([known(250)], 'original')
    expect(second.expenses.find((expense) => expense.id === 'original').monthlyAmounts.july).toBe(80)
    expect(second.expenses.find((expense) => expense.id === 'ordinary')).toMatchObject(ordinary)
    expect(second.preview.annual.delta).toBe(0)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(475)
  })

  it('keeps exact custom schedules and prior snapshots after breakdown, archive and a later ordinary edit', async () => {
    const source = item('original', 450, { ownership: shared, monthlyAmounts: { ...item().monthlyAmounts, july: 200, august: 900 } })
    const db = fixture([source])
    const before = db.year()
    const result = await db.breakdown([known(250, { ownership: shared })])
    expect(result.preview.remaining).toMatchObject({ january: 200, july: 0, august: 650 })
    expect(result.preview.delta.july).toBe(50)
    expect(result.preview.annual.delta).toBe(50)
    expect(financialYearMonthValue(db.year(), '08', 'expenses', 'member-a')).toBe(540)
    expect(financialYearMonthValue(db.year(), '08', 'expenses', 'member-b')).toBe(360)
    const created = result.expenses.find((expense) => expense.id !== 'original')
    await db.mutate('archiveExpense', null, created.id)
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    await mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'update', itemId: 'original', item: { ...db.expenses().find((expense) => expense.id === 'original'), notes: 'Changed later' } })
    for (const month of ['01', '02', '03', '04', '05', '06']) expect(db.year().months[month].expenses).toEqual(before.months[month].expenses)
  })

  it('retains the document and notes when the remaining estimate is exhausted', async () => {
    const db = fixture([item()])
    await db.breakdown([known(500)])
    const residual = db.expenses().find((expense) => expense.id === 'original')
    expect(isExhaustedRemainingEstimate(residual)).toBe(true)
    expect(residual.notes).toBe('Keep my notes')
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(500)
  })

  it('rejects stale source, configuration or sibling previews without writing', async () => {
    const db = fixture([item()])
    const expected = db.expected()
    db.putItem(item('original', 600))
    await expect(db.mutate('breakdownExpense', { expected, items: [known()] }, 'original')).rejects.toThrow('stale-preview')
    expect(db.commits).toHaveLength(0)
    const expected2 = db.expected()
    db.putItem(item('sibling', 5, { entryMode: 'detailed' }))
    await expect(db.mutate('breakdownExpense', { expected: expected2, items: [known()] }, 'original')).rejects.toThrow('stale-preview')
    const expected3 = db.expected()
    db.putConfig({ ...db.config(), categories: { food: { enabled: false } } })
    await expect(db.mutate('breakdownExpense', { expected: expected3, items: [known()] }, 'original')).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
  })

  it('archives and restores at zero, preserving entries and reviews', async () => {
    const source = item('original', 450, { entryMode: 'detailed' })
    const db = fixture([source])
    const tracking = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'original', amount: 100, ownership, date: new Date('2026-07-01') }], reconciliation: { original: { decision: 'tracked', status: 'reviewed', reviewedBy: 'member-a', reviewedAt: null } } }
    db.putTracking(tracking)
    await db.mutate('archiveExpense', null, 'original')
    expect(db.expenses()[0]).toMatchObject({ archived: true, estimate: { amount: 0 }, monthlyAmounts: { july: 0 } })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(100)
    await db.mutate('restoreExpense', null, 'original')
    expect(db.expenses()[0].archived).toBeUndefined()
    expect(db.expenses()[0].estimate.amount).toBe(0)
    expect(db.getTracking()).toEqual(tracking)
    await expect(mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'delete', itemId: 'original' })).rejects.toThrow('history')
  })

  it.each(['archiveExpense', 'restoreExpense', 'breakdownExpense'])('rejects linked mortgages for %s', async (operation) => {
    const db = fixture([item('original', 450, { liabilityId: 'mortgage', entryMode: 'detailed', subcategoryId: 'mortgage_rent', categoryId: 'housing' })])
    await expect(db.mutate(operation, { expected: db.expected(), items: [known()] }, 'original')).rejects.toThrow('mortgage')
    expect(db.commits).toHaveLength(0)
  })

  it('does not redistribute General when adding an ordinary item and blocks implicit conversion', async () => {
    const db = fixture([item('general', 100, { entryMode: 'detailed', itemName: 'General' })])
    await mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'create', item: known(20) })
    expect(db.expenses().find((expense) => expense.id === 'general').estimate.amount).toBe(100)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(120)
    const simple = fixture([item()])
    await expect(mutateFinancialModel(simple.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'create', item: known() })).rejects.toThrow('Break down')
  })

  it.each(['outsider', 'demo'])('rejects unauthorized planning: %s', async (kind) => {
    const db = fixture([], { setup: false })
    await expect(mutateFinancialModel(db.firestore, { workspaceId: kind === 'demo' ? 'worthward_demo' : 'workspace-a', userId: kind === 'outsider' ? 'outsider' : 'member-a', section: 'expenses', operation: 'setupExpenses', planning: { estimates: [{ categoryId: 'food', amount: 0, itemName: 'Food' }] } })).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
  })
})

function fixture(initialItems, { setup = true } = {}) {
  const root = 'workspaces/workspace-a'
  const records = new Map()
  const commits = []
  let generated = 0
  const config = { schemaVersion: 1, setupCompleted: setup, categories: setup ? Object.fromEntries([...new Set(initialItems.map((expense) => expense.categoryId))].map((id) => [id, { enabled: true }])) : {} }
  records.set(root, { memberIds: ['member-a', 'member-b'], entitlement: { tier: 'free' } })
  records.set(`${root}/modelConfig/expenses`, config)
  initialItems.forEach(({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data))
  records.set(`${root}/financialYears/2026`, updateFinancialYearProjection({}, { year: 2026, config: { expenses: config }, expenses: initialItems, sections: ['expenses'] }))
  function ref(path, collection = false) { return { path, id: path.split('/').at(-1), collection: (name) => ref(`${path}/${name}`, true), doc: (id = `generated-${++generated}`) => ref(`${path}/${id}`), where() { return this }, isCollection: collection } }
  const firestore = { collection: (name) => ref(name, true), async runTransaction(callback) {
    const pending = []
    const result = await callback({
      async get(reference) {
        if (reference.isCollection) return { docs: [...records].filter(([path]) => path.startsWith(reference.path + '/') && !path.slice(reference.path.length + 1).includes('/')).map(([path, data]) => ({ id: path.split('/').at(-1), ref: ref(path), data: () => data })) }
        return { exists: records.has(reference.path), data: () => records.get(reference.path) }
      },
      set(reference, data) { pending.push({ path: reference.path, data }) },
      delete(reference) { pending.push({ path: reference.path, deleted: true }) },
    })
    for (const write of pending) { if (write.deleted) records.delete(write.path); else records.set(write.path, write.data) }
    commits.push(pending)
    return result
  } }
  const api = {
    firestore, commits,
    year: () => records.get(`${root}/financialYears/2026`),
    config: () => records.get(`${root}/modelConfig/expenses`),
    expenses: () => [...records].filter(([path]) => path.startsWith(`${root}/modelExpenses/`)).map(([path, data]) => ({ id: path.split('/').at(-1), ...data })),
    putItem: ({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data),
    putConfig: (data) => records.set(`${root}/modelConfig/expenses`, data),
    putTracking: (data) => records.set(`${root}/expenseTracking/2026-07`, data),
    getTracking: () => records.get(`${root}/expenseTracking/2026-07`),
    mutate: (operation, planning, itemId) => mutateFinancialModel(firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation, planning, itemId }),
    expected: () => expensePlanningPreviewState(api.expenses().filter((expense) => expense.categoryId === 'food'), api.config()),
    breakdown: (items, id = 'original') => api.mutate('breakdownExpense', { expected: api.expected(), items }, id),
  }
  return api
}
