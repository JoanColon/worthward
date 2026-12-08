import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import {
  rolloverFinancialMonth,
  syncOpenMonth,
} from '../../functions/features/financial-years/service.js'

// Real Admin SDK transactions against the Firestore emulator (see docs/TESTING.md). Skipped
// unless FIRESTORE_EMULATOR_HOST is set.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-rollover'
const octoberExpenses = {
  categories: {
    food: { subcategories: { groceries: { items: { 'food-a': { reconciled: 80 } } } } },
  },
}
// Months are stored in their canonical shape: amounts live in subcategories and category totals
// are derived. A write to a section of a still-open month keeps its subcategories, so the outcome
// of the race below never depends on whether that write or the close commits first.
const october = {
  positionStatus: 'current',
  positionAsOf: '2026-10-20',
  assets: {
    categories: { cash: { subcategories: { current_account: { total: 1000, items: {} } } } },
  },
  liabilities: { categories: {} },
  income: { categories: {} },
  expenses: octoberExpenses,
}

describe.skipIf(!hasEmulator)('monthly rollover against the Firestore emulator', () => {
  let firestore
  const year = () => firestore.doc(`workspaces/${workspaceId}/financialYears/2026`)

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-rollover-test' }))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.doc(`workspaces/${workspaceId}`))
    await firestore.doc(`workspaces/${workspaceId}`).set({ memberIds: ['uid-a'] })
    await firestore
      .doc(`workspaces/${workspaceId}/expenseTracking/2026-10`)
      .set({ reconciliation: { 'food-a': { decision: 'accepted' } }, entries: [] })
    await year().set({
      schemaVersion: 2,
      year: 2026,
      status: 'active',
      months: { 10: october },
    })
  })

  it('stays consistent under simultaneous rollovers and late open-month writes', async () => {
    await Promise.all([
      rolloverFinancialMonth(firestore, workspaceId, '2026-11-01'),
      rolloverFinancialMonth(firestore, workspaceId, '2026-11-01'),
      rolloverFinancialMonth(firestore, workspaceId, '2026-11-01'),
      syncOpenMonth(firestore, workspaceId, { today: '2026-11-01' }),
      // Income is empty in both the model and the record, so a write landing before the close is
      // harmless and the outcome never depends on which of the two wins the race.
      syncOpenMonth(firestore, workspaceId, { today: '2026-10-31', sections: ['income'] }),
    ])

    const months = (await year().get()).data().months
    expect(months['10'].positionStatus).toBe('closed')
    expect(months['10'].assets.categories.cash.subcategories.current_account.total).toBe(1000)
    expect(months['10'].expenses).toEqual(octoberExpenses)
    expect(months['11'].positionStatus).toBe('current')
    expect(Object.keys(months).sort()).toEqual(['10', '11'])
    const tracking = (
      await firestore.doc(`workspaces/${workspaceId}/expenseTracking/2026-10`).get()
    ).data()
    expect(tracking.reconciliation['food-a'].decision).toBe('accepted')
  })

  it('does not rewrite anything when the rollover is retried', async () => {
    await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')
    const first = (await year().get()).updateTime
    const retry = await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')

    expect(retry.status).toBe('existing')
    expect((await year().get()).updateTime.isEqual(first)).toBe(true)
  })

  it('refuses to write a month the rollover already closed', async () => {
    await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')
    const result = await syncOpenMonth(firestore, workspaceId, {
      today: '2026-10-31',
      sections: ['assets'],
    })

    expect(result.status).toBe('closed')
    expect(
      (await year().get()).data().months['10'].assets.categories.cash.subcategories.current_account
        .total,
    ).toBe(1000)
  })
})
