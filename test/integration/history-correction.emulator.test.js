import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { correctFinancialHistory } from '../../functions/features/financial-years/history-correction.service.js'
import { mutateExpenseTracking } from '../../functions/features/expense-tracking/service.js'

// Real Admin SDK transactions against the Firestore emulator (see docs/TESTING.md). Skipped
// unless FIRESTORE_EMULATOR_HOST is set.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-history'
const ownership = { mode: 'single', shares: [{ memberId: 'uid-a', percentage: 100 }] }
const expense = {
  categoryId: 'transportation',
  subcategoryId: 'fuel_charging',
  itemName: 'Fuel',
  notes: '',
  estimate: { amount: 120, frequency: 'monthly' },
  ownership,
  entryMode: 'detailed',
}
const assetsMonth = {
  categories: {
    cash: {
      subcategories: {
        acc: {
          total: 100,
          memberValues: { 'uid-a': 100 },
          items: {
            acc: { itemName: 'Account', notes: '', total: 100, memberValues: { 'uid-a': 100 } },
          },
        },
      },
    },
  },
}

describe.skipIf(!hasEmulator)('historical correction against the Firestore emulator', () => {
  let firestore
  const workspace = () => firestore.doc(`workspaces/${workspaceId}`)
  const year = () => workspace().collection('financialYears').doc('2026')
  const correction = (overrides) =>
    correctFinancialHistory(firestore, {
      workspaceId,
      userId: 'uid-a',
      period: '2026-10',
      section: 'expenses',
      itemId: 'fuel',
      value: 150,
      ...overrides,
    })

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-history-test' }))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(workspace())
    await workspace().set({ memberIds: ['uid-a'], entitlement: { tier: 'free' } })
    const projected = buildFinancialYearFixture(
      {},
      {
        year: 2026,
        config: { expenses: { categories: { transportation: { enabled: true } } } },
        expenses: [{ id: 'fuel', ...expense }],
        sections: ['expenses'],
      },
    )
    projected.months['10'] = {
      ...projected.months['10'],
      positionStatus: 'closed',
      positionClosure: 'scheduled',
      assets: assetsMonth,
    }
    await year().set({ ...projected, status: 'active' })
    await workspace()
      .collection('modelConfig')
      .doc('expenses')
      .set({ setupCompleted: true, categories: { transportation: { enabled: true } } })
    await workspace()
      .collection('modelConfig')
      .doc('expenseTracking')
      .set({ enabledSubcategories: ['fuel_charging'] })
    await workspace().collection('modelConfig').doc('assets').set({ categories: {} })
    await workspace().collection('modelConfig').doc('liabilities').set({ categories: {} })
    await workspace().collection('modelConfig').doc('income').set({ categories: {} })
    await workspace().collection('modelExpenses').doc('fuel').set(expense)
  })

  it('persists the correction without touching the model, the closed status or other months', async () => {
    const modelBefore = (await workspace().collection('modelExpenses').doc('fuel').get()).data()
    const before = (await year().get()).data()

    await correction({})

    const stored = (await year().get()).data()
    const item =
      stored.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items.fuel
    expect(item).toMatchObject({ estimated: 150, effective: 150, source: 'model', actual: null })
    expect(stored.months['10']).toMatchObject({
      positionStatus: 'closed',
      positionClosure: 'scheduled',
    })
    expect(stored.months['11']).toEqual(before.months['11'])
    expect((await workspace().collection('modelExpenses').doc('fuel').get()).data()).toEqual(
      modelBefore,
    )
  })

  it('corrects a closed asset month from its own snapshot only', async () => {
    await correction({ section: 'assets', itemId: 'acc', value: 250.5 })
    const stored = (await year().get()).data()
    expect(stored.months['10'].assets.categories.cash.subcategories.acc).toMatchObject({
      total: 250.5,
      memberValues: { 'uid-a': 250.5 },
    })
  })

  it('never loses a Tracker reconciliation racing with a correction', async () => {
    const entry = { itemId: 'fuel', amount: 90, date: '2026-10-10', ownership }
    const results = await Promise.allSettled([
      mutateExpenseTracking(firestore, {
        workspaceId,
        userId: 'uid-a',
        period: '2026-10',
        operation: 'createEntry',
        entry,
      }),
      correction({}),
    ])

    expect(results[0].status).toBe('fulfilled')
    const stored = (await year().get()).data()
    const item =
      stored.months['10'].expenses.categories.transportation.subcategories.fuel_charging.items.fuel
    expect(item.actual).toBe(90)
    const tracking = (await workspace().collection('expenseTracking').doc('2026-10').get()).data()
    expect(tracking.entries).toHaveLength(1)
    if (results[1].status === 'fulfilled') expect(item.estimated).toBe(150)
    else expect(results[1].reason.code).toBe('reconciled-expense')
  })

  it('rejects a correction once the Tracker has reconciled the expense', async () => {
    await mutateExpenseTracking(firestore, {
      workspaceId,
      userId: 'uid-a',
      period: '2026-10',
      operation: 'createEntry',
      entry: { itemId: 'fuel', amount: 90, date: '2026-10-10', ownership },
    })
    await expect(correction({})).rejects.toMatchObject({ code: 'reconciled-expense' })
  })

  it('is isolated per workspace', async () => {
    await expect(correction({ userId: 'uid-b' })).rejects.toThrow('membership')
    await expect(correction({ workspaceId: 'other-workspace' })).rejects.toThrow('membership')
  })
})
