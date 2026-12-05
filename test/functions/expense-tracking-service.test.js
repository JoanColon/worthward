import { describe, expect, it } from 'vitest'
import {
  expenseTrackingMutationInput,
  mutateExpenseTracking,
} from '../../functions/features/expense-tracking/service.js'
import { updateFinancialYearProjection } from '../../functions/features/financial-years/projection.js'

const ownership = {
  mode: 'single',
  shares: [{ memberId: 'member-a', percentage: 100 }],
}

describe('atomic expense tracking mutations', () => {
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
})

function createFirestore({ month = null, itemChanges = {}, setupCompleted = true } = {}) {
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
      return documentSnapshot({ enabledSubcategories: ['fuel_charging'] })
    }
    if (target.path === 'workspaces/workspace-a/modelExpenses') {
      return querySnapshot(expenses)
    }
    throw new Error(`Unexpected read: ${target.path}`)
  }

  return {
    writes,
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
    estimateStatus: 'known',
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
