import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { describe, expect, it, vi } from 'vitest'
import { applyModelToOpenMonth } from '../../functions/features/financial-years/projection.js'
import {
  rolloverFinancialMonth,
  syncOpenMonth,
} from '../../functions/features/financial-years/service.js'
import { DEMO_WORKSPACE_ID } from '../../functions/shared/workspaces/demo.js'
import { financialYearMonthValue } from '../../functions/shared/positions/annual-projection.js'
import { buildPositionMonth } from '../../functions/shared/positions/month-builders.js'
import { calculatePositionsAt } from '../../functions/shared/positions/position-calculations.js'

function documentSnapshot(data) {
  return { exists: data != null, data: () => data ?? undefined }
}

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const expenseConfig = { categories: { food: { enabled: true } } }
const groceries = (amount) => ({
  id: 'food-a',
  categoryId: 'food',
  subcategoryId: 'groceries',
  itemName: 'Groceries',
  notes: '',
  entryMode: 'detailed',
  estimate: { amount, frequency: 'monthly' },
  ownership,
})
const salary = (monthlyAmount) => ({
  id: 'salary',
  categoryId: 'employment',
  subcategoryId: 'salary',
  itemName: 'Salary',
  notes: '',
  calculation: { mode: 'monthly_schedule', monthlyAmount },
  ownership,
})
const incomeConfig = { categories: { employment: { enabled: true } } }

async function atClock(date, callback) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(date))
  try {
    return await callback()
  } finally {
    vi.useRealTimers()
  }
}

describe('open-month synchronization boundary', () => {
  const twelveMonths = (expenses) =>
    buildFinancialYearFixture(
      {},
      { year: 2026, sections: ['expenses'], config: { expenses: expenseConfig }, expenses },
    )

  it('writes only the open month and leaves every other month untouched, persisted future ones included', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const original = twelveMonths([groceries(200)])
      const { firestore, writes } = createFirestore({
        financialYear: original,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(50)] },
      })

      const result = await syncOpenMonth(firestore, 'workspace-a', { sections: ['expenses'] })

      expect(result).toMatchObject({ status: 'refreshed', year: 2026, month: '08' })
      const updated = writes.at(-1).data
      expect(financialYearMonthValue(updated, '08', 'expenses')).toBe(50)
      for (const month of Object.keys(original.months).filter((month) => month !== '08')) {
        expect(updated.months[month]).toBe(original.months[month])
      }
      expect(Object.keys(updated.months)).toHaveLength(12)
    })
  })

  it('never writes a month that the calendar close already froze', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const original = twelveMonths([groceries(200)])
      original.months['08'] = { ...original.months['08'], positionStatus: 'closed' }
      const { firestore, writes } = createFirestore({
        financialYear: original,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(50)] },
      })

      const result = await syncOpenMonth(firestore, 'workspace-a', {
        sections: ['expenses'],
        today: '2026-08-15',
      })

      expect(result.status).toBe('closed')
      expect(writes).toEqual([])
    })
  })

  it('does not rewrite a past month even when the schedule has not closed it', async () => {
    await atClock('2026-09-02T12:00:00Z', async () => {
      const original = twelveMonths([groceries(200)])
      expect(original.months['08'].positionStatus).toBeUndefined()
      const { firestore, writes } = createFirestore({
        financialYear: original,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(75)] },
      })

      await syncOpenMonth(firestore, 'workspace-a', { sections: ['expenses'] })

      const updated = writes.at(-1).data
      expect(updated.months['08']).toBe(original.months['08'])
      expect(financialYearMonthValue(updated, '09', 'expenses')).toBe(75)
    })
  })

  it('creates a missing financial year with only the open month and all four sections', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const { firestore, writes } = createFirestore({
        configs: { income: incomeConfig },
        models: { income: [salary(3000)] },
      })

      const result = await syncOpenMonth(firestore, 'workspace-a')

      expect(result).toMatchObject({ status: 'created', year: 2026, month: '08' })
      const created = writes.at(-1).data
      expect(Object.keys(created.months)).toEqual(['08'])
      for (const section of ['assets', 'liabilities', 'income', 'expenses']) {
        expect(created.months['08'][section]).toBeDefined()
      }
      expect(financialYearMonthValue(created, '08', 'income')).toBe(3000)
      expect(created.schemaVersion).toBe(2)
      expect(created.status).toBe('active')
    })
  })

  it('opens a new year without touching the previous one', async () => {
    await atClock('2027-01-02T12:00:00Z', async () => {
      const previous = twelveMonths([groceries(200)])
      const { firestore, writes } = createFirestore({
        financialYear: previous,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(60)] },
      })

      const result = await syncOpenMonth(firestore, 'workspace-a')

      expect(result).toMatchObject({ status: 'created', year: 2027, month: '01' })
      expect(writes).toHaveLength(1)
      expect(writes[0].path).toBe('workspaces/workspace-a/financialYears/2027')
      expect(Object.keys(writes[0].data.months)).toEqual(['01'])
    })
  })

  it('creates a missing month of an existing year without rebuilding earlier months', async () => {
    await atClock('2026-09-02T12:00:00Z', async () => {
      const partial = { ...twelveMonths([groceries(200)]), months: {} }
      partial.months['06'] = twelveMonths([groceries(200)]).months['06']
      const { firestore, writes } = createFirestore({
        financialYear: partial,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(90)] },
      })

      await syncOpenMonth(firestore, 'workspace-a')

      const updated = writes.at(-1).data
      expect(Object.keys(updated.months).sort()).toEqual(['06', '09'])
      expect(updated.months['06']).toBe(partial.months['06'])
    })
  })

  it('keeps Tracker records and decisions of the open month when the model changes', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const original = twelveMonths([groceries(200)])
      const tracking = {
        entries: [{ id: 'entry-a', itemId: 'food-a', amount: 120, ownership }],
        reconciliation: { 'food-a': { decision: 'tracked' } },
      }
      const { firestore, writes } = createFirestore({
        financialYear: original,
        configs: { expenses: expenseConfig },
        models: { expenses: [groceries(500)] },
        trackingMonths: { '2026-08': tracking },
      })

      await syncOpenMonth(firestore, 'workspace-a', { sections: ['expenses'] })

      const item =
        writes.at(-1).data.months['08'].expenses.categories.food.subcategories.groceries
      expect(item).toMatchObject({ estimated: 500, actual: 120, effective: 120 })
    })
  })

  it('keeps position metadata and the other sections of the open month', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const original = twelveMonths([groceries(200)])
      original.months['08'].positionStatus = 'current'
      original.months['08'].positionAsOf = '2026-08-15'
      const { firestore, writes } = createFirestore({
        financialYear: original,
        configs: { expenses: expenseConfig, income: incomeConfig },
        models: { expenses: [groceries(80)], income: [salary(9999)] },
      })

      await syncOpenMonth(firestore, 'workspace-a', { sections: ['expenses'] })

      const month = writes.at(-1).data.months['08']
      expect(month.positionStatus).toBe('current')
      expect(month.positionAsOf).toBe('2026-08-15')
      expect(month.income).toEqual({ categories: {} })
    })
  })

  it('reports an existing open month without writing when only creation is requested', async () => {
    await atClock('2026-08-15T12:00:00Z', async () => {
      const { firestore, writes } = createFirestore({ financialYear: twelveMonths([groceries(1)]) })

      const result = await syncOpenMonth(firestore, 'workspace-a', { createOnly: true })

      expect(result.status).toBe('existing')
      expect(writes).toEqual([])
    })
  })

  it('does nothing for a workspace being deleted', async () => {
    const { firestore, writes } = createFirestore({
      workspace: { deletionPendingAt: { seconds: 1 } },
    })

    const result = await syncOpenMonth(firestore, 'workspace-a')

    expect(result.status).toBe('skipped')
    expect(writes).toEqual([])
  })

  it('rejects an open-month write for a month that is not the calendar month', () => {
    expect(() =>
      applyModelToOpenMonth(null, { year: 2026, month: '03', today: '2026-08-15' }),
    ).toThrow('open month')
  })
})

function createFirestore({
  workspace = {},
  financialYear = null,
  financialYears = {},
  configs = {},
  models = {},
  trackingMonths = {},
} = {}) {
  const writes = []
  const storedFinancialYears = { ...financialYears }
  if (financialYear != null && storedFinancialYears['2026'] == null) {
    storedFinancialYears['2026'] = financialYear
  }

  function reference(path, type = 'document') {
    const value = {
      path,
      type,
      collection(name) {
        return reference(`${path}/${name}`, 'collection')
      },
      doc(id) {
        return reference(`${path}/${id}`, 'document')
      },
      where() {
        return value
      },
      async get() {
        if (path === 'workspaces/workspace-a') return documentSnapshot(workspace)
        if (path.includes('/financialYears/')) {
          const year = path.split('/').at(-1)
          return documentSnapshot(storedFinancialYears[year] ?? null)
        }
        if (path.includes('/modelConfig/')) {
          return documentSnapshot(configs[path.split('/').at(-1)] || { categories: {} })
        }
        if (path.endsWith('/financialYears')) {
          return {
            docs: Object.entries(storedFinancialYears)
              .filter(([, data]) => data?.status === 'active')
              .map(([id, data]) => ({ id, data: () => data })),
          }
        }
        if (path.endsWith('/modelAssets')) return querySnapshot(models.assets)
        if (path.endsWith('/modelLiabilities')) return querySnapshot(models.liabilities)
        if (path.endsWith('/modelExpenses')) return querySnapshot(models.expenses)
        if (path.endsWith('/modelIncome')) return querySnapshot(models.income)
        if (path.endsWith('/expenseTracking')) return { docs: [] }
        if (path.includes('/expenseTracking/')) {
          return documentSnapshot(trackingMonths[path.split('/').at(-1)] ?? null)
        }
        throw new Error(`Unexpected read: ${path}`)
      },
    }
    return value
  }

  const firestore = {
    collection(name) {
      return reference(name, 'collection')
    },
    async runTransaction(callback) {
      return callback({
        get: (target) => target.get(),
        set(target, data) {
          writes.push({ path: target.path, data })
          if (target.path.includes('/financialYears/')) {
            storedFinancialYears[target.path.split('/').at(-1)] = data
          }
        },
      })
    },
  }

  return { firestore, writes }
}

function querySnapshot(documents = []) {
  return {
    docs: documents.map(({ id, ...data }) => ({ id, data: () => data })),
  }
}

describe('monthly rollover', () => {
  const observed = (amount, status = 'current') => ({
    positionStatus: status,
    positionAsOf: '2026-01-15',
    assets: { categories: { cash: { total: amount, subcategories: {} } } },
    liabilities: { categories: {} },
    income: { categories: {} },
    expenses: {
      categories: { food: { subcategories: { groceries: { items: { 'food-a': { reconciled: amount } } } } } },
    },
  })
  const yearOf = (months, extra = {}) => ({
    schemaVersion: 2,
    year: 2026,
    status: 'active',
    months,
    ...extra,
  })

  it('closes the finished month preserving its values and opens the new one from the model', async () => {
    const october = observed(1000)
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '10': october }),
      configs: { income: incomeConfig },
      models: { income: [salary(3000)] },
    })

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    expect(result).toMatchObject({ status: 'rolled', closed: ['2026-10'], opened: true })
    expect(writes).toHaveLength(1)
    const stored = writes[0].data
    const { positionStatus, positionClosure, positionClosedAt, ...preserved } = stored.months['10']
    expect(positionStatus).toBe('closed')
    expect(positionClosure).toBe('scheduled')
    expect(positionClosedAt).toBeDefined()
    const { positionStatus: _status, ...original } = october
    expect(preserved).toEqual(original)
    expect(stored.months['11'].positionStatus).toBe('current')
    expect(financialYearMonthValue(stored, '11', 'income')).toBe(3000)
    expect(Object.keys(stored.months).sort()).toEqual(['10', '11'])
  })

  it('is idempotent: retrying changes neither values nor reconciliations', async () => {
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '10': observed(1000) }),
    })
    await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')
    const afterFirst = structuredClone(writes.at(-1).data.months['10'])
    writes.length = 0

    const second = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    expect(second).toMatchObject({ status: 'existing', closed: [], opened: false })
    expect(writes).toEqual([])
    const third = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-20')
    expect(third.status).toBe('existing')
    expect(afterFirst.positionClosure).toBe('scheduled')
  })

  it('closes December in the previous year and opens January without carrying months over', async () => {
    const { firestore, writes } = createFirestore({
      financialYears: {
        '2026': yearOf({ '11': observed(900, 'closed'), '12': observed(1000) }),
      },
    })

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2027-01-01')

    expect(result).toMatchObject({ status: 'rolled', closed: ['2026-12'], opened: true })
    const previous = writes.find((write) => write.path.endsWith('/2026')).data
    const created = writes.find((write) => write.path.endsWith('/2027')).data
    expect(previous.status).toBe('closed')
    expect(previous.months['12'].positionStatus).toBe('closed')
    expect(previous.months['12'].positionClosure).toBe('scheduled')
    expect(previous.months['11'].positionStatus).toBe('closed')
    expect(Object.keys(created.months)).toEqual(['01'])
  })

  it('recovers late: closes only existing observed months, as recovery, and invents none', async () => {
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '07': observed(700), '09': observed(900) }),
    })

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-20')

    expect(result.closed).toEqual(['2026-07', '2026-09'])
    const stored = writes[0].data
    expect(Object.keys(stored.months).sort()).toEqual(['07', '09', '11'])
    expect(stored.months['07'].positionClosure).toBe('recovery')
    expect(stored.months['09'].positionClosure).toBe('recovery')
    expect(stored.months['09'].assets.categories.cash.total).toBe(900)
  })

  describe('deterministic valuations at the close', () => {
    const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
    const loan = (extra = {}) => ({
      id: 'home-loan',
      categoryId: 'mortgage',
      subcategoryId: 'mortgage',
      itemName: 'Home loan',
      notes: '',
      balance: 10_000,
      valueSource: 'model',
      ownership,
      updatedAt: new Date('2026-10-03T10:00:00Z'),
      detail: {
        mortgage: {
          schemaVersion: 2,
          annualInterestRate: 12,
          monthlyPayment: 1_000,
          startDate: '2025-12-15',
          balanceAnchor: { amount: 10_000, date: '2026-01-15' },
        },
      },
      ...extra,
    })
    const liabilityConfig = { categories: { mortgage: { enabled: true } } }
    // The open month as the last sync recorded it, on the 3rd, before the mid-month payment.
    const recorded = () => {
      const [position] = calculatePositionsAt({
        liabilities: [loan()],
        asOfDate: '2026-10-03',
        workspaceEntitlement: pro,
      }).liabilities
      return {
        ...observed(1000),
        positionAsOf: '2026-10-03',
        liabilities: buildPositionMonth(liabilityConfig.categories, [position], 'balance'),
      }
    }
    const balanceOf = (month) =>
      month.liabilities.categories.mortgage.subcategories.mortgage.items['home-loan'].total
    const balanceAt = (date) =>
      calculatePositionsAt({
        liabilities: [loan()],
        asOfDate: date,
        workspaceEntitlement: pro,
      }).liabilities[0].balance
    const run = (today, model = loan()) => {
      const fake = createFirestore({
        workspace: { entitlement: pro },
        financialYear: yearOf({ '10': recorded() }),
        configs: { liabilities: liabilityConfig },
        models: { liabilities: [model] },
      })
      return rolloverFinancialMonth(fake.firestore, 'workspace-a', today).then(() => fake)
    }

    it('moves an unchanged mortgage to the last day of the month at an ordinary close', async () => {
      const { writes } = await run('2026-11-01')
      const closed = writes[0].data.months['10']

      expect(balanceOf(recorded())).toBe(balanceAt('2026-10-03'))
      expect(balanceOf(closed)).toBe(balanceAt('2026-10-31'))
      expect(balanceOf(closed)).toBeLessThan(balanceAt('2026-10-03'))
      expect(closed.positionClosure).toBe('scheduled')
      expect(closed.positionAsOf).toBe('2026-10-31')
      expect(closed.income).toEqual(recorded().income)
      expect(closed.expenses).toEqual(recorded().expenses)
    })

    it('does not recalculate positions in a recovery close', async () => {
      const { writes } = await run('2026-11-20')
      const closed = writes[0].data.months['10']

      expect(balanceOf(closed)).toBe(balanceAt('2026-10-03'))
      expect(closed.positionClosure).toBe('recovery')
      expect(closed.positionAsOf).toBe('2026-10-03')
    })

    it('ignores a model written between midnight and the schedule', async () => {
      const afterMidnight = loan({ updatedAt: new Date('2026-10-31T23:05:00Z') })
      const { writes } = await run('2026-11-01', afterMidnight)

      expect(balanceOf(writes[0].data.months['10'])).toBe(balanceAt('2026-10-03'))
    })

    it('is idempotent after a refreshed close', async () => {
      const fake = await run('2026-11-01')
      fake.writes.length = 0

      const again = await rolloverFinancialMonth(fake.firestore, 'workspace-a', '2026-11-01')

      expect(again.status).toBe('existing')
      expect(fake.writes).toEqual([])
    })
  })

  it('never applies today’s model to a closed month', async () => {
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '10': observed(1000) }),
      configs: { assets: { categories: { cash: { enabled: true } } } },
      models: { assets: [asset('account', 'current_account', 'Account', 99_999, ownership)] },
    })

    await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    const stored = writes[0].data
    expect(stored.months['10'].assets.categories.cash.total).toBe(1000)
    expect(JSON.stringify(stored.months['10'])).not.toContain('99999')
  })

  it('never converts a never-observed old projection into closed history', async () => {
    const projected = { ...observed(500), positionStatus: undefined }
    delete projected.positionStatus
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '03': projected, '10': observed(1000) }),
    })

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    expect(result.closed).toEqual(['2026-10'])
    expect(writes[0].data.months['03']).toBe(projected)
  })

  it('keeps an open month initialized before the scheduler and persisted future months', async () => {
    const november = observed(1100)
    const december = observed(1200, 'projected')
    const { firestore, writes } = createFirestore({
      financialYear: yearOf({ '10': observed(1000), '11': november, '12': december }),
    })

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    expect(result).toMatchObject({ status: 'rolled', closed: ['2026-10'], opened: false })
    expect(writes[0].data.months['11']).toBe(november)
    expect(writes[0].data.months['12']).toBe(december)
  })

  it('derives dynamic models in memory without writing source documents (active, paused, manual)', async () => {
    const property = (id, valueSource) => ({
      id,
      categoryId: 'real_estate',
      subcategoryId: 'primary_home',
      itemName: id,
      notes: '',
      currentValue: 100_000,
      valueSource,
      ownership,
      detail: {
        realEstate: {
          schemaVersion: 2,
          purchasePrice: 100_000,
          purchaseDate: '2020-01-01',
          annualAppreciationRate: 10,
        },
      },
    })
    const run = async (entitlement) => {
      const { firestore, writes } = createFirestore({
        workspace: { entitlement },
        configs: { assets: { categories: { real_estate: { enabled: true } } } },
        models: { assets: [property('model', 'model'), property('manual', 'manual')] },
      })
      await rolloverFinancialMonth(firestore, 'workspace-a', '2026-01-01')
      expect(writes.map(({ path }) => path)).toEqual(['workspaces/workspace-a/financialYears/2026'])
      const items = writes[0].data.months['01'].assets.categories.real_estate
      return JSON.stringify(items)
    }

    const active = await run({ tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' })
    const paused = await run({
      tier: 'free',
      expiresAt: null,
      lastProEndedAt: '2023-01-01T12:00:00.000Z',
    })

    expect(active).toContain('177156.1')
    expect(paused).toContain('133100')
    expect(paused).toContain('100000')
  })

  it('opens only the current month for a new or inactive workspace', async () => {
    const { firestore, writes } = createFirestore({})

    const result = await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')

    expect(result).toMatchObject({ status: 'rolled', closed: [], opened: true })
    expect(Object.keys(writes[0].data.months)).toEqual(['11'])
  })

  it('skips a workspace being deleted and rejects the demo workspace', async () => {
    const { firestore, writes } = createFirestore({
      workspace: { deletionPendingAt: { seconds: 1 } },
    })
    expect((await rolloverFinancialMonth(firestore, 'workspace-a', '2026-11-01')).status).toBe(
      'skipped',
    )
    expect(writes).toEqual([])
    await expect(rolloverFinancialMonth(null, DEMO_WORKSPACE_ID, '2026-11-01')).rejects.toThrow('read-only')
  })
})

function asset(id, subcategoryId, itemName, currentValue, ownership) {
  return {
    id,
    categoryId: 'cash',
    subcategoryId,
    itemName,
    notes: '',
    currentValue,
    ownership,
  }
}
