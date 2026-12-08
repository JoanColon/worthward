import { describe, expect, it } from 'vitest'
import {
  correctFinancialHistory,
  historyCorrectionInput,
} from '../../functions/features/financial-years/history-correction.service.js'
import { DEMO_WORKSPACE_ID } from '../../functions/shared/workspaces/demo.js'

const NOW = new Date('2026-12-08T12:00:00Z')
const shared = { a: 60, b: 40 }
const item = (total, memberValues = shared, extra = {}) => ({
  itemName: 'Item',
  notes: '',
  total,
  memberValues,
  ...extra,
})
const expenseItem = (estimated, extra = {}) => ({
  itemName: 'Rent',
  notes: '',
  estimated,
  actual: null,
  effective: estimated,
  source: 'model',
  necessity: 'essential',
  estimatedMemberValues: { a: estimated * 0.5, b: estimated * 0.5 },
  actualMemberValues: {},
  memberValues: { a: estimated * 0.5, b: estimated * 0.5 },
  ...extra,
})

function closedMonth() {
  return {
    positionStatus: 'closed',
    positionClosure: 'scheduled',
    positionAsOf: '2026-10-20',
    assets: {
      categories: {
        cash: {
          subcategories: {
            current_account: {
              total: 150,
              memberValues: { a: 90, b: 60 },
              items: { 'asset-1': item(100), 'asset-2': item(50, { a: 30, b: 20 }) },
            },
          },
        },
      },
    },
    liabilities: {
      categories: {
        loan: {
          subcategories: {
            personal_loan: {
              total: 500,
              memberValues: { a: 500 },
              items: { 'loan-1': item(500, { a: 500 }) },
            },
          },
        },
      },
    },
    income: {
      categories: {
        employment: {
          subcategories: {
            salary: {
              total: 3000,
              memberValues: { a: 3000 },
              items: { salary: item(3000, { a: 3000 }, { disposablePercentage: 80 }) },
            },
          },
        },
      },
    },
    expenses: {
      categories: {
        housing: {
          subcategories: {
            rent: {
              estimated: 1000,
              actual: null,
              effective: 1000,
              memberValues: { a: 500, b: 500 },
              estimatedMemberValues: { a: 500, b: 500 },
              actualMemberValues: {},
              items: { rent: expenseItem(1000) },
            },
            groceries: {
              estimated: 200,
              actual: 250,
              effective: 250,
              memberValues: { a: 125, b: 125 },
              estimatedMemberValues: { a: 100, b: 100 },
              actualMemberValues: { a: 125, b: 125 },
              items: {
                food: expenseItem(200, {
                  actual: 250,
                  effective: 250,
                  source: 'tracked',
                  actualMemberValues: { a: 125, b: 125 },
                  memberValues: { a: 125, b: 125 },
                }),
              },
            },
          },
        },
      },
    },
  }
}

function createFirestore({ workspace, year, tracking = null } = {}) {
  const writes = []
  const stored = {
    workspace: workspace ?? { memberIds: ['member-a'] },
    year: year === undefined ? { months: { '10': closedMonth() }, status: 'active' } : year,
  }
  const snap = (data) => ({ exists: data != null, data: () => data ?? undefined })
  const reference = (path) => ({
    path,
    collection: (name) => ({ doc: (id) => reference(`${path}/${name}/${id}`) }),
  })
  const firestore = {
    collection: (name) => ({ doc: (id) => reference(`${name}/${id}`) }),
    async runTransaction(callback) {
      return callback({
        async get(target) {
          if (/^workspaces\/[^/]+$/.test(target.path)) return snap(stored.workspace)
          if (target.path.includes('/financialYears/')) return snap(stored.year)
          if (target.path.includes('/expenseTracking/')) return snap(tracking)
          throw new Error(`The Financial Model must not be read: ${target.path}`)
        },
        update(target, data) {
          writes.push({ path: target.path, data })
        },
      })
    },
  }
  return { firestore, writes }
}

const base = { workspaceId: 'workspace-a', userId: 'member-a', period: '2026-10' }
const run = (firestore, input, now = NOW) =>
  correctFinancialHistory(firestore, { ...base, ...input }, { now })
const written = (writes, section) => writes[0].data[`months.10.${section}`]

describe('historical correction', () => {
  it('corrects an asset, keeping the historical ownership proportion and recalculating aggregates', async () => {
    const { firestore, writes } = createFirestore()
    await run(firestore, { section: 'assets', itemId: 'asset-1', value: 200 })

    const sub = written(writes, 'assets').categories.cash.subcategories.current_account
    expect(sub.items['asset-1']).toMatchObject({ total: 200, memberValues: { a: 120, b: 80 } })
    expect(sub.items['asset-2']).toEqual(item(50, { a: 30, b: 20 }))
    expect(sub.total).toBe(250)
    expect(sub.memberValues).toEqual({ a: 150, b: 100 })
  })

  it('writes only the corrected section and keeps the month closed', async () => {
    const { firestore, writes } = createFirestore()
    await run(firestore, { section: 'liabilities', itemId: 'loan-1', value: 450 })

    expect(writes).toHaveLength(1)
    expect(Object.keys(writes[0].data).sort()).toEqual(['months.10.liabilities', 'updatedAt'])
    const sub = written(writes, 'liabilities').categories.loan.subcategories.personal_loan
    expect(sub.items['loan-1']).toMatchObject({ total: 450, memberValues: { a: 450 } })
    expect(sub.total).toBe(450)
  })

  it('corrects income preserving the disposable percentage', async () => {
    const { firestore, writes } = createFirestore()
    await run(firestore, { section: 'income', itemId: 'salary', value: 3200.5 })

    const sub = written(writes, 'income').categories.employment.subcategories.salary
    expect(sub.items.salary).toMatchObject({ total: 3200.5, disposablePercentage: 80 })
    expect(sub.total).toBe(3200.5)
  })

  it('corrects a non-reconciled expense and recalculates estimated, effective and members', async () => {
    const { firestore, writes } = createFirestore()
    await run(firestore, { section: 'expenses', itemId: 'rent', value: 1200 })

    const { rent, groceries } = written(writes, 'expenses').categories.housing.subcategories
    expect(rent.items.rent).toMatchObject({
      estimated: 1200,
      effective: 1200,
      source: 'model',
      actual: null,
      necessity: 'essential',
      memberValues: { a: 600, b: 600 },
      estimatedMemberValues: { a: 600, b: 600 },
    })
    expect(rent).toMatchObject({ estimated: 1200, effective: 1200, actual: null })
    expect(groceries).toEqual(closedMonth().expenses.categories.housing.subcategories.groceries)
  })

  it('rejects reconciled expenses, from the snapshot or from the Tracker document', async () => {
    const { firestore, writes } = createFirestore()
    await expect(run(firestore, { section: 'expenses', itemId: 'food', value: 10 })).rejects.toMatchObject({
      code: 'reconciled-expense',
    })
    const tracked = createFirestore({
      tracking: { entries: [{ id: 'e', itemId: 'rent', amount: 5 }], reconciliation: {} },
    })
    await expect(run(tracked.firestore, { section: 'expenses', itemId: 'rent', value: 10 })).rejects.toMatchObject({
      code: 'reconciled-expense',
    })
    const decided = createFirestore({
      tracking: { entries: [], reconciliation: { rent: { decision: 'tracked' } } },
    })
    await expect(run(decided.firestore, { section: 'expenses', itemId: 'rent', value: 10 })).rejects.toMatchObject({
      code: 'reconciled-expense',
    })
    expect([...writes, ...tracked.writes, ...decided.writes]).toEqual([])
  })

  it.each([
    ['the current month', '2026-12'],
    ['a future month', '2027-01'],
  ])('rejects %s', async (_name, period) => {
    const { firestore, writes } = createFirestore()
    await expect(
      run(firestore, { period, section: 'assets', itemId: 'asset-1', value: 1 }),
    ).rejects.toMatchObject({ code: 'period-not-historical' })
    expect(writes).toEqual([])
  })

  it('rejects absent, not closed and old-unstatused months', async () => {
    const { firestore } = createFirestore()
    await expect(
      run(firestore, { period: '2026-09', section: 'assets', itemId: 'asset-1', value: 1 }),
    ).rejects.toMatchObject({ code: 'month-not-found' })
    for (const status of ['current', undefined]) {
      const month = closedMonth()
      if (status) month.positionStatus = status
      else delete month.positionStatus
      const open = createFirestore({ year: { months: { '10': month } } })
      await expect(
        run(open.firestore, { section: 'assets', itemId: 'asset-1', value: 1 }),
      ).rejects.toMatchObject({ code: 'month-not-closed' })
      expect(open.writes).toEqual([])
    }
  })

  it('rejects unknown items, invalid amounts and invalid sections', async () => {
    const { firestore, writes } = createFirestore()
    await expect(run(firestore, { section: 'assets', itemId: 'ghost', value: 1 })).rejects.toMatchObject({ code: 'item-not-found' })
    for (const value of [-1, '10', null, NaN, Infinity]) {
      await expect(run(firestore, { section: 'assets', itemId: 'asset-1', value })).rejects.toMatchObject({ code: 'invalid-value' })
    }
    await expect(run(firestore, { section: 'networth', itemId: 'asset-1', value: 1 })).rejects.toMatchObject({ code: 'invalid-section' })
    expect(writes).toEqual([])
  })

  it('edits an item that no longer exists in the model, without reading the model', async () => {
    // The fake throws on any model read; the item exists only in the historical snapshot.
    const { firestore, writes } = createFirestore()
    await run(firestore, { section: 'assets', itemId: 'asset-2', value: 80 })
    expect(written(writes, 'assets').categories.cash.subcategories.current_account.items['asset-2'].total).toBe(80)
  })

  it('cannot infer ownership from an item recorded at zero among several members', async () => {
    const month = closedMonth()
    month.assets.categories.cash.subcategories.current_account.items['asset-2'] = item(0, { a: 0, b: 0 })
    const { firestore } = createFirestore({ year: { months: { '10': month } } })
    await expect(run(firestore, { section: 'assets', itemId: 'asset-2', value: 5 })).rejects.toMatchObject({ code: 'ownership-unknown' })
    month.assets.categories.cash.subcategories.current_account.items['asset-2'] = item(0, { a: 0 })
    const single = createFirestore({ year: { months: { '10': month } } })
    await run(single.firestore, { section: 'assets', itemId: 'asset-2', value: 5 })
    expect(written(single.writes, 'assets').categories.cash.subcategories.current_account.items['asset-2'].memberValues).toEqual({ a: 5 })
  })

  it('drops the external valuation provenance of a manually corrected value', async () => {
    const month = closedMonth()
    month.assets.categories.cash.subcategories.current_account.items['asset-1'].valuation = { source: 'google_sheets' }
    const { firestore, writes } = createFirestore({ year: { months: { '10': month } } })
    await run(firestore, { section: 'assets', itemId: 'asset-1', value: 7 })
    expect(written(writes, 'assets').categories.cash.subcategories.current_account.items['asset-1'].valuation).toBeUndefined()
  })

  it('requires membership, a live workspace and a mutable workspace', async () => {
    for (const workspace of [{ memberIds: ['other'] }, { memberIds: ['member-a'], deletionPendingAt: { seconds: 1 } }]) {
      const { firestore, writes } = createFirestore({ workspace })
      await expect(run(firestore, { section: 'assets', itemId: 'asset-1', value: 1 })).rejects.toThrow('membership')
      expect(writes).toEqual([])
    }
    await expect(
      correctFinancialHistory(null, { ...base, workspaceId: DEMO_WORKSPACE_ID, section: 'assets', itemId: 'asset-1', value: 1 }),
    ).rejects.toThrow('read-only')
  })

  it('normalizes the callable input', () => {
    expect(
      historyCorrectionInput({ workspaceId: ' w ', period: '2026-10', section: 'income', itemId: ' i ', value: 3 }, 'u'),
    ).toEqual({ workspaceId: 'w', userId: 'u', period: '2026-10', section: 'income', itemId: 'i', value: 3 })
  })
})
