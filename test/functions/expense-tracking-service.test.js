import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { describe, expect, it } from 'vitest'
import {
  expenseTrackingMutationInput,
  mutateExpenseTracking,
} from '../../functions/features/expense-tracking/service.js'
import { expenseReviewState, expenseReviewPreview } from '../../functions/shared/expenses/review.js'

const ownership = {
  mode: 'single',
  shares: [{ memberId: 'member-a', percentage: 100 }],
}

describe('atomic expense tracking mutations', () => {
  it('confirms a mixed review atomically, matches preview and preserves every other month', async () => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'car-1', amount: 135, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: {} }
    const db = createFirestore({ month })
    const expected = db.expected()
    const decisions = { 'car-1': 'tracked', 'car-2': 'model' }
    expect(expenseReviewPreview(expected, decisions).preview).toBe(215)
    const before = structuredClone(db.year)
    const result = await mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation', decisions, expected })
    expect(result.month.reconciliation).toEqual({ 'car-1': { decision: 'tracked' }, 'car-2': { decision: 'model' } })
    const tracking = db.writes.find(({ path }) => path.endsWith('expenseTracking/2026-10')).data
    expect(Object.keys(tracking).sort()).toEqual(['entries', 'reconciliation', 'schemaVersion', 'updatedAt', 'updatedBy'])
    expect(tracking.reconciliation).toEqual({ 'car-1': { decision: 'tracked' }, 'car-2': { decision: 'model' } })
    const year = db.writes.find(({ path }) => path.endsWith('financialYears/2026')).data
    expect(year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.effective).toBe(215)
    for (const id of Object.keys(before.months).filter((id) => id !== '10')) expect(year.months[id]).toEqual(before.months[id])
    expect(db.writes).toHaveLength(2)
  })

  it('requires explicit zero confirmation and otherwise writes nothing', async () => {
    const db = createFirestore()
    const input = { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation', decisions: { 'car-1': 'tracked' }, expected: db.expected() }
    await expect(mutateExpenseTracking(db.firestore, input)).rejects.toThrow('Confirm no expenses')
    expect(db.writes).toEqual([])
    const result = await mutateExpenseTracking(db.firestore, { ...input, confirmedZeroItemIds: ['car-1'] })
    expect(result.month.reconciliation['car-1']).toEqual({ decision: 'tracked' })
    expect(db.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].effective).toBe(0)
  })

  it.each(['records', 'estimate', 'decision', 'archive'])('rejects a stale preview after %s change without partial writes', async (kind) => {
    const month = { schemaVersion: 2, entries: [], reconciliation: {} }
    const db = createFirestore({ month })
    const expected = db.expected()
    if (kind === 'records') month.entries.push({ id: 'new', itemId: 'car-1', amount: 25, ownership, date: timestamp(new Date('2026-10-10T12:00:00Z')), notes: '' })
    if (kind === 'estimate') db.year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].estimated = 150
    if (kind === 'decision') month.reconciliation['car-2'] = { decision: 'combined' }
    if (kind === 'archive') db.expenses[0].archived = true
    await expect(mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation', decisions: { 'car-1': 'model', 'car-2': 'combined' }, expected })).rejects.toThrow('stale-review-preview')
    expect(db.writes).toEqual([])
  })

  it('keeps a custom snapshot estimate while reviewing archived inactive history', async () => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'car-1', amount: 135, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: {} }
    const db = createFirestore({ month, enabledSubcategories: [], itemChanges: { archived: true } })
    const snapshot = db.year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']
    snapshot.estimated = 77
    const expected = db.expected()
    const result = await mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation', decisions: { 'car-1': 'combined' }, expected })
    expect(result.month.reconciliation['car-1']).toEqual({ decision: 'combined' })
    expect(db.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ estimated: 77, effective: 212 })
  })
  it.each([
    { archived: true },
  ])('rejects new tracking for ineligible items: %j', async (changes) => {
    const { firestore, writes } = createFirestore({ itemChanges: changes })
    await expect(mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry',
      entry: { itemId: 'car-1', amount: 135, date: '2026-10-10', ownership },
    })).rejects.toThrow('not eligible')
    expect(writes).toEqual([])
  })

  it.each([
    ['a simple category total', { entryMode: 'simple', subcategoryId: 'transportation_unclassified' }, 'transportation_unclassified'],
    ['a zero-budget Unclassified', { entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category', subcategoryId: 'transportation_unclassified', estimate: { amount: 0, frequency: 'monthly' } }, 'transportation_unclassified'],
  ])('records into %s and keeps history after tracking is disabled', async (_name, itemChanges, subcategoryId) => {
    const db = createFirestore({ itemChanges, enabledSubcategories: [subcategoryId] })
    const result = await mutateExpenseTracking(db.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry',
      entry: { itemId: 'car-1', amount: 150, date: '2026-10-10', ownership },
    })
    expect(result.month.entries).toHaveLength(1)
    const item = db.writes.find(({ path }) => path.endsWith('financialYears/2026')).data.months['10'].expenses.categories.transportation.subcategories[subcategoryId].items['car-1']
    expect(item).toMatchObject({ actual: 150 })
    // Preferences changed later: the entry stays editable and visible in the snapshot.
    const disabled = createFirestore({ itemChanges, enabledSubcategories: [], month: result.month })
    await mutateExpenseTracking(disabled.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'updateEntry',
      entryId: result.month.entries[0].id, entry: { amount: 160, date: '2026-10-10', ownership },
    })
    await expect(mutateExpenseTracking(disabled.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry',
      entry: { itemId: 'car-1', amount: 5, date: '2026-10-11', ownership },
    })).rejects.toThrow('not eligible')
  })

  it('reads only what each entry operation needs, never the whole expense model', async () => {
    const always = [
      'workspace',
      'expenseTracking/2026-10',
      'financialYears/2026',
      'modelConfig/expenses',
    ]
    const entry = { itemId: 'car-1', amount: 5, date: '2026-10-11', ownership }
    const db = createFirestore()
    const input = { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10' }
    const { month } = await mutateExpenseTracking(db.firestore, {
      ...input,
      operation: 'createEntry',
      entry,
    })
    expect(db.reads).toEqual([...always, 'modelConfig/expenseTracking', 'modelExpenses/car-1'])

    for (const operation of ['updateEntry', 'deleteEntry']) {
      const next = createFirestore({ month })
      await mutateExpenseTracking(next.firestore, {
        ...input,
        operation,
        entryId: month.entries[0].id,
        entry,
      })
      expect(next.reads).toEqual(always)
    }
  })

  it('requires membership on the backend', async () => {
    const { firestore, writes } = createFirestore()
    await expect(mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a', userId: 'outsider', period: '2026-10', operation: 'setReconciliation',
      decisions: { 'car-1': 'tracked' },
    })).rejects.toThrow('membership')
    expect(writes).toEqual([])
  })

  it('requires completed onboarding on the backend', async () => {
    const { firestore, writes } = createFirestore({ setupCompleted: false })
    await expect(mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation',
      decisions: { 'car-1': 'tracked' },
    })).rejects.toThrow('onboarding')
    expect(writes).toEqual([])
  })

  it('normalizes callable input', () => {
    expect(
      expenseTrackingMutationInput(
        { workspaceId: ' workspace-a ', period: '2026-10', operation: 'deleteEntry' },
        'member-a',
      ),
    ).toMatchObject({
      workspaceId: 'workspace-a',
      userId: 'member-a',
      period: '2026-10',
      operation: 'deleteEntry',
    })
  })

  it('writes a new entry and its materialized month atomically', async () => {
    const { firestore, writes } = createFirestore()
    const result = await mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      period: '2026-10',
      operation: 'createEntry',
      entry: {
        itemId: 'car-1',
        amount: 135,
        date: '2026-10-10',
        notes: 'Fuel',
        ownership,
      },
    })

    expect(result.month.entries).toEqual([
      expect.objectContaining({ itemId: 'car-1', amount: 135, notes: 'Fuel' }),
    ])
    expect(writes.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        'workspaces/workspace-a/expenseTracking/2026-10',
        'workspaces/workspace-a/financialYears/2026',
      ]),
    )
    const year = writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    expect(
      year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.actual,
    ).toBe(135)
  })

  it('preserves the decision after an edit and recalculates the effective amount', async () => {
    const { firestore, writes } = createFirestore({
      month: {
        schemaVersion: 2,
        entries: [
          {
            id: 'entry-a',
            itemId: 'car-1',
            amount: 120,
            date: timestamp(new Date(2026, 9, 10, 12)),
            notes: '',
            ownership,
          },
        ],
        reconciliation: {
          'car-1': { decision: 'tracked' },
        },
      },
    })

    const result = await mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      period: '2026-10',
      operation: 'updateEntry',
      entryId: 'entry-a',
      entry: {
        itemId: 'car-1',
        amount: 135,
        date: '2026-10-10',
        notes: '',
        ownership,
      },
    })

    expect(result.month.reconciliation['car-1']).toEqual({ decision: 'tracked' })
    const year = writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    expect(year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'])
      .toMatchObject({ estimated: 120, actual: 135, effective: 135, source: 'tracked' })
  })

  it('rejects reconciliation for an item that does not exist', async () => {
    const { firestore } = createFirestore()
    await expect(
      mutateExpenseTracking(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        period: '2026-10',
        operation: 'setReconciliation',
        decisions: { missing: 'tracked' },
      }),
    ).rejects.toThrow('does not exist in this month')
  })

  it.each([
    ['model', { update: 120, delete: 120 }, { update: 35, delete: null }],
    ['tracked', { update: 35, delete: 0 }, { update: 35, delete: 0 }],
    ['combined', { update: 155, delete: 120 }, { update: 35, delete: null }],
  ])('corrects archived inactive history keeping %s, including deletion of the last entry', async (decision, effective, actual) => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry-a', itemId: 'car-1', amount: 25, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: { 'car-1': { decision } } }
    for (const operation of ['updateEntry', 'deleteEntry']) {
      const { firestore, writes } = createFirestore({ month, itemChanges: { archived: true }, enabledSubcategories: [] })
      const result = await mutateExpenseTracking(firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation, entryId: 'entry-a', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', notes: 'Corrected', ownership } })
      expect(result.month.reconciliation['car-1']).toEqual({ decision })
      expect(result.month.entries).toHaveLength(operation === 'deleteEntry' ? 0 : 1)
      expect(writes).toHaveLength(2)
      const key = operation === 'deleteEntry' ? 'delete' : 'update'
      const item = writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']
      expect(item).toMatchObject({ effective: effective[key], actual: actual[key] })
    }
  })

  it('rejects every mutation on a future month without writing', async () => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry-a', itemId: 'car-1', amount: 25, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: {} }
    const now = new Date('2026-09-15T12:00:00Z')
    for (const [operation, extra] of [
      ['createEntry', { entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } }],
      ['updateEntry', { entryId: 'entry-a', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } }],
      ['deleteEntry', { entryId: 'entry-a' }],
      ['setReconciliation', { decisions: { 'car-1': 'tracked' } }],
    ]) {
      const db = createFirestore({ month })
      await expect(mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation, ...extra }, { now })).rejects.toThrow('Future months')
      expect(db.writes).toEqual([])
    }
  })

  it('allows the current month and corrections of position-closed past months', async () => {
    const db = createFirestore()
    db.year.months['10'].positionStatus = 'closed'
    await mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } }, { now: new Date('2026-10-31T12:00:00Z') })
    const year = db.writes[1].data
    expect(year.months['10'].positionStatus).toBe('closed')
    expect(year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].actual).toBe(35)
  })

  it('creates the open month from the model when Tracker is used before it exists', async () => {
    const db = createFirestore({ withoutFinancialYear: true })
    await mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } }, { now: new Date('2026-10-15T12:00:00Z') })
    const year = db.writes.find(({ path }) => path.endsWith('financialYears/2026')).data
    expect(Object.keys(year.months)).toEqual(['10'])
    expect(year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ estimated: 120, actual: 35 })
    expect(db.writes.some(({ path }) => path.endsWith('expenseTracking/2026-10'))).toBe(true)
  })

  it('does not rebuild a past month that was never recorded', async () => {
    const db = createFirestore({ withoutMonths: ['09'] })
    await expect(mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-09', operation: 'createEntry', entry: { itemId: 'car-1', amount: 35, date: '2026-09-11', ownership } }, { now: new Date('2026-10-15T12:00:00Z') })).rejects.toThrow('month must exist')
    expect(db.writes).toEqual([])
  })

  it('corrects history whose item no longer exists in Planning using the month snapshot', async () => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry-a', itemId: 'car-1', amount: 25, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: { 'car-1': { decision: 'tracked' } } }
    const update = createFirestore({ month, deletedModelIds: ['car-1'] })
    await mutateExpenseTracking(update.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'updateEntry', entryId: 'entry-a', entry: { itemId: 'car-1', amount: 40, date: '2026-10-12', ownership } })
    expect(update.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ estimated: 120, effective: 40 })
    const review = createFirestore({ month, deletedModelIds: ['car-1'] })
    await mutateExpenseTracking(review.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'setReconciliation', decisions: { 'car-1': 'combined' }, expected: review.expected() })
    expect(review.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ effective: 145, source: 'combined' })
    const removal = createFirestore({ month, deletedModelIds: ['car-1'] })
    await mutateExpenseTracking(removal.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'deleteEntry', entryId: 'entry-a' })
    expect(removal.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ actual: 0, effective: 0 })
    const creation = createFirestore({ month, deletedModelIds: ['car-1'] })
    await expect(mutateExpenseTracking(creation.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-1', amount: 5, date: '2026-10-12', ownership } })).rejects.toThrow('does not exist')
    expect(creation.writes).toEqual([])
  })

  it('rejects new records for a model item absent from the month snapshot', async () => {
    const db = createFirestore({ extraModelItems: [modelExpense('car-3', 50)] })
    await expect(mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-3', amount: 5, date: '2026-10-12', ownership } })).rejects.toThrow('does not exist in this month')
    expect(db.writes).toEqual([])
  })

  it('only recalculates the affected item and preserves consolidated siblings', async () => {
    const db = createFirestore()
    const subcategory = db.year.months['10'].expenses.categories.transportation.subcategories.fuel_charging
    // car-2 holds a consolidated value whose Tracker records no longer exist.
    subcategory.items['car-2'] = { ...subcategory.items['car-2'], actual: 95, effective: 95, source: 'tracked', actualMemberValues: { 'member-a': 95 }, memberValues: { 'member-a': 95 } }
    const before = structuredClone(db.year)
    await mutateExpenseTracking(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } })
    const year = db.writes[1].data
    const updated = year.months['10'].expenses.categories.transportation.subcategories.fuel_charging
    expect(updated.items['car-2']).toEqual(before.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-2'])
    expect(updated).toMatchObject({ estimated: 200, actual: 130, effective: 215, memberValues: { 'member-a': 215 } })
    for (const field of ['assets', 'liabilities', 'income']) expect(year.months['10'][field]).toEqual(before.months['10'][field])
    for (const id of Object.keys(before.months).filter((id) => id !== '10')) expect(year.months[id]).toEqual(before.months[id])
  })

  it('rejects reassignment of a historical entry even to another active item', async () => {
    const { firestore, writes } = createFirestore({ month: { schemaVersion: 2, entries: [{ id: 'entry-a', itemId: 'car-1', amount: 25, ownership }], reconciliation: {} } })
    await expect(mutateExpenseTracking(firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'updateEntry', entryId: 'entry-a', entry: { itemId: 'car-2', amount: 35, date: '2026-10-11', ownership } })).rejects.toThrow('cannot change')
    expect(writes).toEqual([])
  })

  it('rejects new records after deactivation', async () => {
    const { firestore, writes } = createFirestore({ enabledSubcategories: [] })
    await expect(mutateExpenseTracking(firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', ownership } })).rejects.toThrow('not eligible')
    expect(writes).toEqual([])
  })
})

function createFirestore({ month = null, itemChanges = {}, setupCompleted = true, enabledSubcategories = ['fuel_charging'], deletedModelIds = [], extraModelItems = [], withoutFinancialYear = false, withoutMonths = [] } = {}) {
  const writes = []
  const reads = []
  const projected = [
    { ...modelExpense('car-1', 120), ...itemChanges },
    modelExpense('car-2', 80),
  ]
  const financialYear = buildFinancialYearFixture({}, {
    year: 2026,
    config: { expenses: { categories: { transportation: { enabled: true } } } },
    expenses: projected,
    sections: ['expenses'],
  })
  for (const id of withoutMonths) delete financialYear.months[id]
  // The editable model may drift from the month snapshot after the month was projected.
  const expenses = [...projected.filter(({ id }) => !deletedModelIds.includes(id)), ...extraModelItems]

  function reference(path, kind = 'document') {
    return {
      path,
      kind,
      id: path.split('/').at(-1),
      collection(name) {
        return reference(`${path}/${name}`, 'collection')
      },
      doc(id = 'generated-entry') {
        return reference(`${path}/${id}`)
      },
    }
  }

  function snapshot(target) {
    if (target.path === 'workspaces/workspace-a') {
      return documentSnapshot({ memberIds: ['member-a'] })
    }
    if (target.path === 'workspaces/workspace-a/expenseTracking/2026-09') {
      return documentSnapshot(null)
    }
    if (target.path === 'workspaces/workspace-a/expenseTracking/2026-10') {
      return documentSnapshot(month)
    }
    if (target.path === 'workspaces/workspace-a/financialYears/2026') {
      return documentSnapshot(withoutFinancialYear ? null : financialYear)
    }
    if (['assets', 'liabilities', 'income'].some((id) => target.path.endsWith(`/modelConfig/${id}`))) {
      return documentSnapshot({ categories: {} })
    }
    if (['modelAssets', 'modelLiabilities', 'modelIncome'].some((name) => target.path.endsWith(`/${name}`))) {
      return querySnapshot([])
    }
    if (target.path === 'workspaces/workspace-a/modelConfig/expenses') {
      return documentSnapshot({ setupCompleted, categories: { transportation: { enabled: true } } })
    }
    if (target.path === 'workspaces/workspace-a/modelConfig/expenseTracking') {
      return documentSnapshot({ enabledSubcategories })
    }
    if (target.path === 'workspaces/workspace-a/modelExpenses') {
      return querySnapshot(expenses)
    }
    if (target.path.startsWith('workspaces/workspace-a/modelExpenses/')) {
      const found = expenses.find(({ id }) => id === target.id)
      return documentSnapshot(found ? (({ id: _, ...data }) => data)(found) : null)
    }
    throw new Error(`Unexpected read: ${target.path}`)
  }

  return {
    writes,
    reads,
    year: financialYear,
    expenses,
    expected: () => expenseReviewState({ financialMonth: financialYear.months['10'], trackingMonth: month, modelItems: expenses, config: { setupCompleted, categories: { transportation: { enabled: true } } }, enabledSubcategories }),
    firestore: {
      collection(name) {
        return reference(name, 'collection')
      },
      async runTransaction(callback) {
        return callback({
          get: async (target) => {
            reads.push(target.path.replace('workspaces/workspace-a', '').slice(1) || 'workspace')
            return snapshot(target)
          },
          set(target, data) {
            writes.push({ path: target.path, data })
          },
        })
      },
    },
  }
}

function modelExpense(id, amount) {
  return {
    id,
    categoryId: 'transportation',
    subcategoryId: 'fuel_charging',
    itemName: id,
    notes: '',
    estimate: { amount, frequency: 'monthly' },
    ownership,
    entryMode: 'detailed',
  }
}

function documentSnapshot(data) {
  return { exists: data != null, data: () => data ?? undefined }
}

function querySnapshot(items) {
  return {
    docs: items.map(({ id, ...data }) => ({ id, data: () => data })),
  }
}

function timestamp(date) {
  return { toDate: () => date }
}
