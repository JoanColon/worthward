import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import {
  getFirestore,
  Timestamp,
} from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import {
  rolloverFinancialMonth,
  syncOpenMonth,
} from '../../functions/features/financial-years/service.js'
import { calculatePositionsAt } from '../../functions/shared/positions/position-calculations.js'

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
  describe('deterministic valuations at the close', () => {
    const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
    const loan = (updatedAt = '2026-10-03T10:00:00Z') => ({
      categoryId: 'mortgage',
      subcategoryId: 'mortgage',
      itemName: 'Home loan',
      notes: '',
      balance: 10_000,
      valueSource: 'model',
      ownership: {
        mode: 'shared',
        shares: [
          { memberId: 'uid-a', percentage: 60 },
          { memberId: 'uid-b', percentage: 40 },
        ],
      },
      updatedAt: Timestamp.fromDate(new Date(updatedAt)),
      detail: {
        mortgage: {
          schemaVersion: 2,
          annualInterestRate: 12,
          monthlyPayment: 1_000,
          startDate: '2025-12-15',
          balanceAnchor: { amount: 10_000, date: '2026-01-15' },
        },
      },
    })
    const balanceAt = (date) =>
      calculatePositionsAt({
        liabilities: [{ id: 'home-loan', ...loan() }],
        asOfDate: date,
        workspaceEntitlement: pro,
      }).liabilities[0].balance
    const month10 = async () => (await year().get()).data().months['10']
    const mortgageItem = (month) =>
      month.liabilities.categories.mortgage.subcategories.mortgage.items['home-loan']

    // The open month is initialised on the 3rd and nothing mutates it before the close.
    async function openOctoberOnThe3rd(model) {
      await firestore.recursiveDelete(firestore.doc(`workspaces/${workspaceId}`))
      await firestore
        .doc(`workspaces/${workspaceId}`)
        .set({ memberIds: ['uid-a'], entitlement: pro })
      await firestore.doc(`workspaces/${workspaceId}/modelConfig/liabilities`).set({
        schemaVersion: 1,
        setupCompleted: true,
        categories: { mortgage: { enabled: true } },
      })
      await firestore.doc(`workspaces/${workspaceId}/modelLiabilities/home-loan`).set(model)
      await syncOpenMonth(firestore, workspaceId, { today: '2026-10-03', createOnly: true })
      // The app opening later in the month does not refresh the month (createOnly).
      expect(
        (await syncOpenMonth(firestore, workspaceId, { today: '2026-10-20', createOnly: true }))
          .status,
      ).toBe('existing')
    }

    it('records the mid-month payment when the month is closed on the 1st', async () => {
      await openOctoberOnThe3rd(loan())
      const before = mortgageItem(await month10())
      expect(before.total).toBe(balanceAt('2026-10-03'))

      await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')

      const closed = await month10()
      const item = mortgageItem(closed)
      expect(closed.positionStatus).toBe('closed')
      expect(closed.positionClosure).toBe('scheduled')
      expect(closed.positionAsOf).toBe('2026-10-31')
      expect(item.total).toBe(balanceAt('2026-10-31'))
      expect(item.total).toBeLessThan(before.total)
      expect(item.memberValues['uid-a'] / item.total).toBeCloseTo(0.6, 2)
      expect(item.memberValues['uid-a'] + item.memberValues['uid-b']).toBeCloseTo(item.total, 2)
    })

    it('keeps the recorded value in a recovery close and after a late model change', async () => {
      await openOctoberOnThe3rd(loan())
      const recorded = mortgageItem(await month10()).total
      await rolloverFinancialMonth(firestore, workspaceId, '2026-11-20')
      expect(mortgageItem(await month10()).total).toBe(recorded)
      expect((await month10()).positionClosure).toBe('recovery')

      // The model is edited between midnight and the schedule: the previous month ignores it.
      await openOctoberOnThe3rd(loan())
      await firestore
        .doc(`workspaces/${workspaceId}/modelLiabilities/home-loan`)
        .update({ updatedAt: Timestamp.fromDate(new Date('2026-10-31T23:05:00Z')) })
      await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')
      expect(mortgageItem(await month10()).total).toBe(recorded)
    })

    it('is idempotent and never rewrites the closed month afterwards', async () => {
      await openOctoberOnThe3rd(loan())
      await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')
      const closedAt = (await year().get()).updateTime
      const value = mortgageItem(await month10()).total

      const retry = await rolloverFinancialMonth(firestore, workspaceId, '2026-11-01')
      const late = await syncOpenMonth(firestore, workspaceId, { today: '2026-10-31' })

      expect(retry.status).toBe('existing')
      expect(late.status).toBe('closed')
      expect((await year().get()).updateTime.isEqual(closedAt)).toBe(true)
      expect(mortgageItem(await month10()).total).toBe(value)
    })
  })
})
