import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { doc, setDoc } from 'firebase/firestore'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'

// Real client SDK, real stores and real shared engine against the Firestore emulator.
// Skipped unless FIRESTORE_EMULATOR_HOST is set (see docs/TESTING.md).
const holder = vi.hoisted(() => ({ db: null }))
vi.mock('@/firebase/firebase', () => ({
  get db() {
    return holder.db
  },
  auth: {},
  functions: {},
  storage: {},
}))
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn(), getFunctions: vi.fn() }))
vi.mock('@/services/firebase/subscription.service', () => ({
  subscribeUserSubscription: vi.fn(),
  subscribeUserTrial: vi.fn(),
}))
vi.mock('@/services/firebase/financial-years.service', () => {
  const fail = vi.fn(() => {
    throw new Error('The Financial Model must not read financialYears')
  })
  return { getFinancialYear: fail, subscribeFinancialYear: fail, ensureFinancialYear: fail }
})

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'uid-a', percentage: 60 },
    { memberId: 'uid-b', percentage: 40 },
  ],
}
const single = { mode: 'single', shares: [{ memberId: 'uid-a', percentage: 100 }] }
const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
const free = { tier: 'free', expiresAt: null, lastProEndedAt: '2025-06-15T12:00:00.000Z' }
const monthly = (amount) => ({ amount, frequency: 'monthly' })

describe.skipIf(!hasEmulator)('Financial Model real time (Firestore emulator)', () => {
  let environment
  let model
  let stores
  let workspaceStore
  let runId = 0
  let workspaceId

  beforeAll(async () => {
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':')
    environment = await initializeTestEnvironment({
      projectId: process.env.GCLOUD_PROJECT || 'worthward-rules-test',
      firestore: { host, port: Number(port), rules: readFileSync('firestore.rules', 'utf8') },
    })
  })
  afterAll(() => environment?.cleanup())

  async function seedWorkspace(
    id,
    { memberIds = ['uid-a', 'uid-b'], entitlement = pro, documents },
  ) {
    await environment.withSecurityRulesDisabled(async (context) => {
      const firestore = context.firestore()
      await setDoc(doc(firestore, 'workspaces', id), {
        memberIds,
        members: {},
        entitlement,
      })
      for (const [section, collection] of [
        ['assets', 'modelAssets'],
        ['liabilities', 'modelLiabilities'],
        ['income', 'modelIncome'],
        ['expenses', 'modelExpenses'],
      ]) {
        const content = documents[section]
        await setDoc(doc(firestore, 'workspaces', id, 'modelConfig', section), {
          schemaVersion: 1,
          setupCompleted: true,
          categories: content.categories,
        })
        for (const item of content.items) {
          await setDoc(doc(firestore, 'workspaces', id, collection, item.id), item)
        }
      }
    })
  }

  async function write(path, data) {
    await environment.withSecurityRulesDisabled((context) =>
      setDoc(doc(context.firestore(), ...path), data),
    )
  }

  const documents = (overrides = {}) => ({
    assets: {
      categories: { cash: { enabled: true } },
      items: [
        {
          id: 'account',
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Account',
          currentValue: 1000,
          ownership: shared,
        },
      ],
    },
    liabilities: { categories: { loan: { enabled: true } }, items: [] },
    income: {
      categories: { employment: { enabled: true } },
      items: [
        {
          id: 'salary',
          categoryId: 'employment',
          subcategoryId: 'salary',
          itemName: 'Salary',
          calculation: { mode: 'monthly_schedule', monthlyAmount: 3000 },
          ownership: single,
        },
      ],
    },
    expenses: {
      categories: { food: { enabled: true } },
      items: [
        {
          id: 'groceries',
          categoryId: 'food',
          subcategoryId: 'groceries',
          itemName: 'Groceries',
          estimate: monthly(500),
          necessity: 'lifestyle',
          ownership: shared,
        },
      ],
    },
    ...overrides,
  })

  beforeEach(async () => {
    holder.db = environment.authenticatedContext('uid-a').firestore()
    setActivePinia(createPinia())
    vi.resetModules()
    const [{ useFinancialModel, disposeFinancialModel }, workspaces] = await Promise.all([
      import('@/composables/useFinancialModel'),
      import('@/stores/workspace-store'),
    ])
    disposeFinancialModel()
    model = useFinancialModel()
    workspaceStore = workspaces.useWorkspaceStore()
    stores = {
      selectors: await import('../../functions/shared/positions/annual-projection.js'),
    }
    workspaceId = `phase3-${Date.now()}-${++runId}`
  })

  const register = (id, entitlement = pro) => {
    workspaceStore.workspaces = [...workspaceStore.workspaces, { id, entitlement }]
  }
  const annual = (section) => stores.selectors.financialYearFlowValue(model.plan.value, section)

  it('loads the model from the server with no financialYears and no cross-state', async () => {
    await seedWorkspace(workspaceId, { documents: documents() })
    register(workspaceId)
    await model.ensureLoaded(workspaceId)

    expect(model.status.value).toBe('ready')
    expect(annual('income')).toBe(36_000)
    expect(annual('expenses')).toBe(6000)
    model.stop()
  })

  it('applies another member change in real time', async () => {
    await seedWorkspace(workspaceId, { documents: documents() })
    register(workspaceId)
    await model.ensureLoaded(workspaceId)

    await write(['workspaces', workspaceId, 'modelExpenses', 'rent'], {
      categoryId: 'food',
      subcategoryId: 'groceries',
      itemName: 'Rent',
      estimate: monthly(1000),
      necessity: 'essential',
      ownership: shared,
    })

    await vi.waitFor(() => expect(annual('expenses')).toBe(18_000))
    model.stop()
  })

  it('reflects Investments value and income updates written outside the page', async () => {
    await seedWorkspace(workspaceId, { documents: documents() })
    register(workspaceId)
    await model.ensureLoaded(workspaceId)
    const net = () => stores.selectors.financialYearMonthValue(model.plan.value, '12', 'netWorth')
    expect(net()).toBe(1000)

    await write(['workspaces', workspaceId, 'modelAssets', 'account'], {
      ...documents().assets.items[0],
      currentValue: 2500,
    })
    await write(['workspaces', workspaceId, 'modelIncome', 'dividends'], {
      categoryId: 'employment',
      subcategoryId: 'salary',
      itemName: 'Dividends',
      calculation: { mode: 'monthly_schedule', monthlyAmount: 100 },
      ownership: single,
    })

    await vi.waitFor(() => expect(net()).toBe(2500))
    await vi.waitFor(() => expect(annual('income')).toBe(37_200))
    model.stop()
  })

  it('scopes values by member from the same plan', async () => {
    await seedWorkspace(workspaceId, { documents: documents() })
    register(workspaceId)
    await model.ensureLoaded(workspaceId)
    const { financialYearFlowValue } = stores.selectors

    expect(financialYearFlowValue(model.plan.value, 'expenses', 'uid-a')).toBe(3600)
    expect(financialYearFlowValue(model.plan.value, 'expenses', 'uid-b')).toBe(2400)
    model.stop()
  })

  it('plans an empty but fully loaded model as zeros instead of waiting forever', async () => {
    const empty = { categories: {}, items: [] }
    await seedWorkspace(workspaceId, {
      documents: { assets: empty, liabilities: empty, income: empty, expenses: empty },
    })
    register(workspaceId)
    await model.ensureLoaded(workspaceId)

    expect(model.status.value).toBe('ready')
    expect(annual('expenses')).toBe(0)
    model.stop()
  })

  it('switches workspace without mixing state and ignores the previous workspace', async () => {
    const other = `${workspaceId}-b`
    await seedWorkspace(workspaceId, { documents: documents() })
    await seedWorkspace(other, {
      documents: documents({
        income: { categories: { employment: { enabled: true } }, items: [] },
      }),
    })
    register(workspaceId)
    register(other)
    await model.ensureLoaded(workspaceId)
    expect(annual('income')).toBe(36_000)

    await model.ensureLoaded(other)
    expect(model.workspaceId.value).toBe(other)
    expect(annual('income')).toBe(0)

    await write(['workspaces', workspaceId, 'modelExpenses', 'late'], {
      categoryId: 'food',
      subcategoryId: 'groceries',
      itemName: 'Late',
      estimate: monthly(9999),
      necessity: 'essential',
      ownership: shared,
    })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(annual('expenses')).toBe(6000)
    model.stop()
  })

  it('reports an error for a workspace the user cannot read and recovers on the next one', async () => {
    const foreign = `${workspaceId}-foreign`
    await seedWorkspace(foreign, { memberIds: ['someone-else'], documents: documents() })
    await seedWorkspace(workspaceId, { documents: documents() })
    register(foreign)
    register(workspaceId)

    await model.ensureLoaded(foreign)
    expect(model.hasError.value).toBe(true)
    expect(model.plan.value).toBeNull()

    await model.ensureLoaded(workspaceId)
    expect(model.status.value).toBe('ready')
    expect(model.hasError.value).toBe(false)
    model.stop()
  })

  it('keeps the same plan for equal models regardless of persisted financialYears', async () => {
    const other = `${workspaceId}-b`
    await seedWorkspace(workspaceId, { documents: documents() })
    await seedWorkspace(other, { documents: documents() })
    await write(['workspaces', other, 'financialYears', '2026'], {
      year: 2026,
      months: { '01': { expenses: { categories: {} } } },
    })
    register(workspaceId)
    register(other)

    await model.ensureLoaded(workspaceId)
    const first = JSON.stringify(model.plan.value)
    await model.ensureLoaded(other)

    expect(JSON.stringify(model.plan.value)).toBe(first)
    model.stop()
  })

  it('applies the Free and Pro entitlement of the workspace', async () => {
    await seedWorkspace(workspaceId, { entitlement: free, documents: documents() })
    register(workspaceId, free)
    await model.ensureLoaded(workspaceId)

    expect(model.status.value).toBe('ready')
    expect(annual('income')).toBe(36_000)
    model.stop()
  })
})
