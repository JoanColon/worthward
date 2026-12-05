import { describe, expect, it } from 'vitest'
import {
  expenseTrackingMutationInput,
  mutateExpenseTracking,
} from '../../functions/features/expense-tracking/service.js'
import { updateFinancialYearProjection } from '../../functions/features/financial-years/projection.js'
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
    expect(result.month.reconciliation['car-2']).toMatchObject({ decision: 'model', status: 'reviewed' })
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
    expect(result.month.reconciliation['car-1']).toMatchObject({ decision: 'tracked', status: 'reviewed' })
    expect(db.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].effective).toBe(0)
  })

  it.each(['records', 'estimate', 'decision', 'archive'])('rejects a stale preview after %s change without partial writes', async (kind) => {
    const month = { schemaVersion: 2, entries: [], reconciliation: {} }
    const db = createFirestore({ month })
    const expected = db.expected()
    if (kind === 'records') month.entries.push({ id: 'new', itemId: 'car-1', amount: 25, ownership, date: timestamp(new Date('2026-10-10T12:00:00Z')), notes: '' })
    if (kind === 'estimate') db.year.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].estimated = 150
    if (kind === 'decision') month.reconciliation['car-2'] = { decision: 'combined', status: 'reviewed' }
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
    expect(result.month.reconciliation['car-1'].status).toBe('reviewed')
    expect(db.writes[1].data.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1']).toMatchObject({ estimated: 77, effective: 212 })
  })
  it.each([
    { entryMode: 'simple' },
    { archived: true },
    { isRemainingEstimate: true },
  ])('rejects new tracking for ineligible items: %j', async (changes) => {
    const { firestore, writes } = createFirestore({ itemChanges: changes })
    await expect(mutateExpenseTracking(firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation: 'createEntry',
      entry: { itemId: 'car-1', amount: 135, date: '2026-10-10', ownership },
    })).rejects.toThrow('not eligible')
    expect(writes).toEqual([])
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

  it('preserves a decision and marks it pending after an edit', async () => {
    const { firestore } = createFirestore({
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
          'car-1': { decision: 'tracked', status: 'reviewed' },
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

    expect(result.month.reconciliation['car-1']).toMatchObject({
      decision: 'tracked',
      status: 'pending',
    })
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
    ).rejects.toThrow('does not exist')
  })

  it.each(['model', 'tracked', 'combined'])('corrects archived inactive history and keeps %s pending, including deletion of the last entry', async (decision) => {
    const month = { schemaVersion: 2, entries: [{ id: 'entry-a', itemId: 'car-1', amount: 25, date: timestamp(new Date('2026-10-10T12:00:00Z')), ownership, notes: '' }], reconciliation: { 'car-1': { decision, status: 'reviewed' } } }
    for (const operation of ['updateEntry', 'deleteEntry']) {
      const { firestore, writes } = createFirestore({ month, itemChanges: { archived: true }, enabledSubcategories: [] })
      const result = await mutateExpenseTracking(firestore, { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10', operation, entryId: 'entry-a', entry: { itemId: 'car-1', amount: 35, date: '2026-10-11', notes: 'Corrected', ownership } })
      expect(result.month.reconciliation['car-1']).toMatchObject({ decision, status: 'pending' })
      expect(result.month.entries).toHaveLength(operation === 'deleteEntry' ? 0 : 1)
      expect(writes).toHaveLength(2)
    }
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

function createFirestore({ month = null, itemChanges = {}, setupCompleted = true, enabledSubcategories = ['fuel_charging'] } = {}) {
  const writes = []
  const expenses = [
    { ...modelExpense('car-1', 120), ...itemChanges },
    modelExpense('car-2', 80),
  ]
  const financialYear = updateFinancialYearProjection({}, {
    year: 2026,
    config: { expenses: { categories: { transportation: { enabled: true } } } },
    expenses,
    sections: ['expenses'],
  })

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
    if (target.path === 'workspaces/workspace-a/expenseTracking/2026-10') {
      return documentSnapshot(month)
    }
    if (target.path === 'workspaces/workspace-a/financialYears/2026') {
      return documentSnapshot(financialYear)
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
    throw new Error(`Unexpected read: ${target.path}`)
  }

  return {
    writes,
    year: financialYear,
    expenses,
    expected: () => expenseReviewState({ financialMonth: financialYear.months['10'], trackingMonth: month, modelItems: expenses, config: { setupCompleted, categories: { transportation: { enabled: true } } }, enabledSubcategories }),
    firestore: {
      collection(name) {
        return reference(name, 'collection')
      },
      async runTransaction(callback) {
        return callback({
          get: async (target) => snapshot(target),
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
