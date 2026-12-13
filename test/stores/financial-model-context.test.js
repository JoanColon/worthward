import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

const mocks = vi.hoisted(() => ({
  subscriptions: [],
  subscribeModelSection: vi.fn(),
  financialYearReads: vi.fn(),
}))

vi.mock('@/services/firebase/model-subscriptions.service', () => ({
  subscribeModelSection: mocks.subscribeModelSection,
}))
vi.mock('@/services/firebase/investment-portfolios.service', () => ({}))
vi.mock('@/services/firebase/financial-model-mutations.service', () => ({}))
vi.mock('@/services/firebase/subscription.service', () => ({
  subscribeUserSubscription: vi.fn(),
  subscribeUserTrial: vi.fn(),
}))
vi.mock('@/services/firebase/workspace.service', () => ({}))
vi.mock('@/services/firebase/user-preferences.service', () => ({}))
// Phase 2 invariant: the model never reads FinancialYears, whatever they contain.
vi.mock('@/services/firebase/financial-years.service', () => ({
  getFinancialYear: mocks.financialYearReads,
  subscribeFinancialYear: mocks.financialYearReads,
  ensureFinancialYear: mocks.financialYearReads,
}))
vi.mock('@/services/firebase/history.service', () => ({
  getFinancialHistory: mocks.financialYearReads,
}))

import { buildAnnualPlan } from '../../functions/shared/positions/annual-plan.js'
import {
  financialYearAvailableIncomeValue,
  financialYearFlowValue,
  financialYearMonthCategoryValue,
  financialYearMonthValue,
} from '../../functions/shared/positions/annual-projection.js'
import { disposeFinancialModel, useFinancialModel } from '../../src/composables/useFinancialModel'
import { useAssetsStore } from '../../src/stores/assets-store'
import { useEntitlementsStore } from '../../src/stores/entitlements-store'
import { useExpensesStore } from '../../src/stores/expenses-store'
import { useIncomeStore } from '../../src/stores/income-store'
import { useLiabilitiesStore } from '../../src/stores/liabilities-store'
import { useWorkspaceStore } from '../../src/stores/workspace-store'

const NOW = Date.parse('2026-12-08T12:00:00.000Z')
const AS_OF = '2026-12-08'
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'member-a', percentage: 60 },
    { memberId: 'member-b', percentage: 40 },
  ],
}
const single = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
const free = { tier: 'free', expiresAt: null, lastProEndedAt: '2025-06-15T12:00:00.000Z' }

function modelDocuments() {
  return {
    assets: {
      config: {
        setupCompleted: true,
        categories: {
          cash: { enabled: true },
          investment: { enabled: true },
          real_estate: { enabled: true },
          other: { enabled: true },
        },
      },
      items: [
        {
          id: 'other-estimate',
          categoryId: 'other',
          subcategoryId: 'other',
          itemName: 'Other',
          currentValue: 750,
          entryMode: 'simple',
          ownership: shared,
        },
        {
          id: 'account',
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Account',
          currentValue: 1000,
          ownership: shared,
        },
        {
          id: 'portfolio',
          categoryId: 'investment',
          subcategoryId: 'stocks',
          itemName: 'Portfolio',
          currentValue: 20_000,
          valueSource: 'model',
          ownership: single,
          detail: { portfolio: { spreadsheetId: 'sheet', cache: { lastCheckedAt: 1 } } },
        },
        {
          id: 'flat',
          categoryId: 'real_estate',
          subcategoryId: 'primary_home',
          itemName: 'Flat',
          currentValue: 100_000,
          valueSource: 'model',
          ownership: shared,
          detail: {
            realEstate: {
              schemaVersion: 2,
              purchasePrice: 100_000,
              purchaseDate: '2020-01-01',
              annualAppreciationRate: 10,
            },
          },
        },
      ],
    },
    liabilities: {
      config: { setupCompleted: true, categories: { loan: { enabled: true } } },
      items: [
        {
          id: 'car',
          categoryId: 'loan',
          subcategoryId: 'car',
          itemName: 'Car',
          balance: 5000,
          ownership: single,
        },
      ],
    },
    income: {
      config: { setupCompleted: true, categories: { employment: { enabled: true } } },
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
      config: { setupCompleted: true, categories: { food: { enabled: true } } },
      items: [
        {
          id: 'groceries',
          categoryId: 'food',
          subcategoryId: 'groceries',
          itemName: 'Groceries',
          notes: '',
          estimate: { amount: 500, frequency: 'monthly' },
          necessity: 'essential',
          ownership: shared,
        },
      ],
    },
  }
}

const emptyDocuments = () =>
  Object.fromEntries(
    ['assets', 'liabilities', 'income', 'expenses'].map((section) => [
      section,
      { config: { setupCompleted: false, categories: {} }, items: [] },
    ]),
  )

const sections = ['assets', 'liabilities', 'income', 'expenses']
const live = (workspaceId, section) =>
  mocks.subscriptions.filter(
    (subscription) =>
      subscription.workspaceId === workspaceId &&
      subscription.section === section &&
      !subscription.stopped,
  )

/** Delivers a settled snapshot of one section as the Firestore listener would. */
function emit(workspaceId, section, { config, items }, { settled = true } = {}) {
  for (const subscription of mocks.subscriptions.filter(
    (candidate) => candidate.workspaceId === workspaceId && candidate.section === section,
  )) {
    if (config) subscription.handlers.onConfig(config, settled)
    if (items) subscription.handlers.onItems(items, settled)
  }
}

function deliver(workspaceId, documents) {
  for (const section of sections) emit(workspaceId, section, documents[section])
}

function setup(workspaceId = 'workspace-a', entitlement = pro) {
  const workspaces = useWorkspaceStore()
  workspaces.workspaces = [
    { id: workspaceId, entitlement },
    { id: 'workspace-b', entitlement: pro },
  ]
  useEntitlementsStore().now = NOW
  return useFinancialModel()
}

describe('useFinancialModel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    disposeFinancialModel()
    mocks.subscriptions.length = 0
    mocks.financialYearReads.mockReset()
    mocks.subscribeModelSection.mockReset().mockImplementation((workspaceId, section, handlers) => {
      const subscription = { workspaceId, section, handlers, stopped: false }
      mocks.subscriptions.push(subscription)
      return () => {
        subscription.stopped = true
      }
    })
  })

  it('is idle before a request and loading, never zero, until every section is settled', async () => {
    const model = setup()
    expect(model.status.value).toBe('idle')
    expect(model.plan.value).toBeNull()

    const loaded = model.ensureLoaded('workspace-a')
    expect(model.status.value).toBe('loading')
    expect(model.plan.value).toBeNull()

    const documents = modelDocuments()
    for (const section of ['assets', 'liabilities', 'income']) {
      emit('workspace-a', section, documents[section])
    }
    expect(model.status.value).toBe('loading')
    expect(model.plan.value).toBeNull()

    emit('workspace-a', 'expenses', { config: documents.expenses.config }, {})
    expect(model.plan.value).toBeNull()
    emit('workspace-a', 'expenses', { items: documents.expenses.items })
    await loaded

    expect(model.status.value).toBe('ready')
    expect(model.plan.value).not.toBeNull()
  })

  it('ignores an empty snapshot served only from the local cache', () => {
    const model = setup()
    model.ensureLoaded('workspace-a')
    for (const section of sections) {
      emit('workspace-a', section, { config: { categories: {} }, items: [] }, { settled: false })
    }

    expect(model.status.value).toBe('loading')
    expect(model.plan.value).toBeNull()
  })

  it('plans a correctly loaded empty model as zeros', async () => {
    const model = setup()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', emptyDocuments())
    await loaded

    expect(model.status.value).toBe('ready')
    expect(financialYearMonthValue(model.plan.value, '12', 'netWorth')).toBe(0)
    expect(financialYearFlowValue(model.plan.value, 'expenses')).toBe(0)
    expect(financialYearFlowValue(model.plan.value, 'income')).toBe(0)
  })

  it('plans exactly what the shared engine plans for the same sources, without FinancialYears', async () => {
    const model = setup()
    const documents = modelDocuments()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', documents)
    await loaded

    const expected = buildAnnualPlan({
      year: 2026,
      asOfDate: AS_OF,
      config: Object.fromEntries(sections.map((section) => [section, documents[section].config])),
      assets: documents.assets.items,
      liabilities: documents.liabilities.items,
      income: documents.income.items,
      expenses: documents.expenses.items,
      workspaceEntitlement: pro,
    })
    expect(model.plan.value).toEqual(expected)
    expect(model.year.value).toBe(2026)
    expect(
      financialYearMonthCategoryValue(model.plan.value, '12', 'assets', 'real_estate'),
    ).toBeGreaterThan(100_000)
    expect(
      financialYearMonthCategoryValue(model.plan.value, '12', 'assets', 'other', 'member-b'),
    ).toBe(300)
    expect(financialYearFlowValue(model.plan.value, 'expenses', 'member-b')).toBe(2400)
    expect(mocks.financialYearReads).not.toHaveBeenCalled()
  })

  it('produces identical current and planned results for equal models and different histories', async () => {
    const results = []
    for (const [workspaceId, history] of [
      ['workspace-a', { netWorth: 1 }],
      ['workspace-b', { netWorth: 999_999 }],
    ]) {
      mocks.financialYearReads.mockResolvedValue(history) // never consumed by the model
      disposeFinancialModel()
      setActivePinia(createPinia())
      mocks.subscriptions.length = 0
      const model = setup(workspaceId)
      const loaded = model.ensureLoaded(workspaceId)
      deliver(workspaceId, modelDocuments())
      await loaded
      results.push(model.plan.value)
    }

    expect(results[0]).toEqual(results[1])
    expect(mocks.financialYearReads).not.toHaveBeenCalled()
  })

  it('does not plan reconciliations, tracking or corrections', async () => {
    const model = setup()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', modelDocuments())
    await loaded

    const groceries = model.plan.value.months['03'].expenses.categories.food.subcategories.groceries
    expect(groceries.actual).toBeNull()
    expect(groceries.effective).toBe(groceries.estimated)
    expect(groceries.items.groceries.source).toBe('model')
    expect(Object.keys(model.plan.value).sort()).toEqual(['months', 'schemaVersion', 'year'])
  })

  it('applies Free and Pro entitlements and the demo clock', async () => {
    const values = {}
    for (const [label, entitlement] of [
      ['pro', pro],
      ['free', free],
    ]) {
      disposeFinancialModel()
      setActivePinia(createPinia())
      mocks.subscriptions.length = 0
      const model = setup('workspace-a', entitlement)
      const loaded = model.ensureLoaded('workspace-a')
      deliver('workspace-a', modelDocuments())
      await loaded
      values[label] = financialYearMonthCategoryValue(
        model.plan.value,
        '12',
        'assets',
        'real_estate',
      )
    }
    expect(values.pro).not.toBe(values.free)

    disposeFinancialModel()
    setActivePinia(createPinia())
    mocks.subscriptions.length = 0
    const workspaces = useWorkspaceStore()
    workspaces.workspaces = [{ id: 'worthward_demo', entitlement: undefined }]
    useEntitlementsStore().now = Date.parse('2031-05-05T00:00:00.000Z')
    const demo = useFinancialModel()
    const loaded = demo.ensureLoaded('worthward_demo')
    deliver('worthward_demo', emptyDocuments())
    await loaded
    expect(demo.asOfDate.value).toBe('2026-11-26')
    expect(demo.year.value).toBe(2026)
  })

  it('propagates changes from other members and Investments syncs through the subscriptions', async () => {
    const model = setup()
    const documents = modelDocuments()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', documents)
    await loaded
    const first = model.plan.value
    expect(model.plan.value).toBe(first) // computed once, shared by every consumer
    expect(useFinancialModel()).toBe(model)

    const investment = () =>
      financialYearMonthCategoryValue(model.plan.value, '12', 'assets', 'investment')
    expect(investment()).toBe(20_000)
    expect(financialYearAvailableIncomeValue(model.plan.value)).toBe(36_000)

    // Portfolio sync: the asset valuation and its linked dividend income change together.
    emit('workspace-a', 'assets', {
      items: documents.assets.items.map((item) =>
        item.id === 'portfolio' ? { ...item, currentValue: 25_500 } : item,
      ),
    })
    emit('workspace-a', 'income', {
      items: [
        ...documents.income.items,
        {
          id: 'dividends',
          categoryId: 'employment',
          subcategoryId: 'salary',
          itemName: 'Dividends',
          calculation: { mode: 'recurring', amount: 1200, frequency: 'yearly' },
          ownership: single,
        },
      ],
    })
    expect(model.plan.value).not.toBe(first)
    expect(investment()).toBe(25_500)
    expect(financialYearAvailableIncomeValue(model.plan.value)).toBe(37_200)

    // Another member edits a config and a liability.
    emit('workspace-a', 'liabilities', {
      items: [{ ...documents.liabilities.items[0], balance: 4000 }],
    })
    expect(financialYearMonthValue(model.plan.value, '12', 'liabilities')).toBe(4000)
    await nextTick()
  })

  it('subscribes once per section and workspace and reuses the data for category pages', async () => {
    const model = setup()
    const assets = useAssetsStore()
    const loaded = Promise.all([
      model.ensureLoaded('workspace-a'),
      model.ensureLoaded('workspace-a'),
    ])
    deliver('workspace-a', modelDocuments())
    await loaded
    await model.ensureLoaded('workspace-a')

    expect(mocks.subscribeModelSection).toHaveBeenCalledTimes(4)
    for (const section of sections) expect(live('workspace-a', section)).toHaveLength(1)

    await model.ensureLoaded('workspace-a')
    expect(mocks.subscribeModelSection).toHaveBeenCalledTimes(4)
    expect(assets.itemsForCategory('cash').map(({ id }) => id)).toEqual(['account'])
    expect(assets.itemsForCategory('investment')).toHaveLength(1)
  })

  it('keeps persisted documents raw and exposes the effective valuation as a read view', async () => {
    const model = setup()
    const assets = useAssetsStore()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', modelDocuments())
    await loaded

    expect(assets.allItems.find(({ id }) => id === 'flat').currentValue).toBe(100_000)
    expect(assets.itemsForCategory('real_estate')[0].currentValue).toBeGreaterThan(100_000)
  })

  it('cancels listeners on stop, logout reset and workspace change, and ignores stale events', async () => {
    const model = setup()
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', modelDocuments())
    await loaded
    const staleSubscriptions = [...mocks.subscriptions]

    const switched = model.ensureLoaded('workspace-b')
    expect(staleSubscriptions.every(({ stopped }) => stopped)).toBe(true)
    expect(model.status.value).toBe('loading')
    expect(model.plan.value).toBeNull()

    // A late event from the previous workspace must not reach the active one.
    for (const subscription of staleSubscriptions) {
      subscription.handlers.onConfig({ categories: { cash: { enabled: true } } }, true)
      subscription.handlers.onItems([{ id: 'ghost', categoryId: 'cash', currentValue: 9e9 }], true)
    }
    expect(model.plan.value).toBeNull()
    deliver('workspace-b', emptyDocuments())
    await switched
    expect(model.workspaceId.value).toBe('workspace-b')
    expect(financialYearMonthValue(model.plan.value, '12', 'assets')).toBe(0)
    expect(useAssetsStore().allItems).toEqual([])

    for (const section of sections) expect(live('workspace-b', section)).toHaveLength(1)
    useAssetsStore().reset()
    useLiabilitiesStore().reset()
    useIncomeStore().reset()
    useExpensesStore().reset()
    for (const section of sections) expect(live('workspace-b', section)).toHaveLength(0)
    expect(model.status.value).toBe('idle')
    expect(model.plan.value).toBeNull()

    model.ensureLoaded('workspace-a')
    model.stop()
    expect(sections.every((section) => live('workspace-a', section).length === 0)).toBe(true)
  })

  it('reports a listener error as error without a plan and releases the listeners', async () => {
    const model = setup()
    const loaded = model.ensureLoaded('workspace-a')
    const failure = new Error('permission-denied')
    const documents = modelDocuments()
    for (const section of ['assets', 'liabilities', 'expenses']) {
      emit('workspace-a', section, documents[section])
    }
    live('workspace-a', 'income')[0].handlers.onError(failure)
    await loaded

    expect(model.status.value).toBe('error')
    expect(model.error.value).toBe(failure)
    expect(model.plan.value).toBeNull()
    expect(live('workspace-a', 'income')).toHaveLength(0)

    const retried = model.ensureLoaded('workspace-a', { force: true })
    deliver('workspace-a', emptyDocuments())
    await retried
    expect(model.status.value).toBe('ready')
  })

  it('waits for the workspace entitlement before planning', async () => {
    const model = setup()
    useWorkspaceStore().workspaces = []
    const loaded = model.ensureLoaded('workspace-a')
    deliver('workspace-a', modelDocuments())
    await loaded
    expect(model.status.value).toBe('loading')
    expect(model.plan.value).toBeNull()

    useWorkspaceStore().workspaces = [{ id: 'workspace-a', entitlement: pro }]
    expect(model.status.value).toBe('ready')
  })
})
