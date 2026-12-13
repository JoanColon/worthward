import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const mocks = vi.hoisted(() => ({
  subscribeModelSection: vi.fn(),
  subscriptions: [],
  createAsset: vi.fn(),
  createLiability: vi.fn(),
  createIncome: vi.fn(),
  createExpense: vi.fn(),
}))

vi.mock('@/services/firebase/model-subscriptions.service', () => ({
  subscribeModelSection: mocks.subscribeModelSection,
}))

vi.mock('@/services/firebase/assets.service', () => ({
  createAsset: mocks.createAsset,
  deleteAsset: vi.fn(),
  deleteAssetCategory: vi.fn(),
  saveAssetsCategories: vi.fn(),
  updateAsset: vi.fn(),
  breakdownAsset: vi.fn(),
}))

vi.mock('@/services/firebase/liabilities.service', () => ({
  createLiability: mocks.createLiability,
  deleteLiability: vi.fn(),
  deleteLiabilityCategory: vi.fn(),
  saveLiabilitiesCategories: vi.fn(),
  updateLiability: vi.fn(),
  breakdownLiability: vi.fn(),
}))

vi.mock('@/services/firebase/income.service', () => ({
  createIncome: mocks.createIncome,
  deleteIncome: vi.fn(),
  deleteIncomeCategory: vi.fn(),
  saveIncomeCategories: vi.fn(),
  updateIncome: vi.fn(),
}))

vi.mock('@/services/firebase/expenses.service', () => ({
  createExpense: mocks.createExpense,
  deleteExpense: vi.fn(),
  deleteExpenseCategory: vi.fn(),
  saveExpensesSetup: vi.fn(),
  updateExpense: vi.fn(),
  updateExpensesCategories: vi.fn(),
}))

vi.mock('@/services/firebase/investment-portfolios.service', () => ({
  disconnectInvestmentPortfolio: vi.fn(),
  saveInvestmentPortfolio: vi.fn(),
}))

import { useAssetsStore } from '../../src/stores/assets-store'
import { useExpensesStore } from '../../src/stores/expenses-store'
import { useIncomeStore } from '../../src/stores/income-store'
import { useLiabilitiesStore } from '../../src/stores/liabilities-store'

const storeCases = [
  {
    name: 'assets',
    useStore: useAssetsStore,
    create: mocks.createAsset,
    add: (store) => store.addAsset('workspace-a', { categoryId: 'first' }, []),
    resultKey: 'asset',
  },
  {
    name: 'liabilities',
    useStore: useLiabilitiesStore,
    create: mocks.createLiability,
    add: (store) => store.addLiability('workspace-a', { categoryId: 'first' }, []),
    resultKey: 'liability',
  },
  {
    name: 'income',
    useStore: useIncomeStore,
    create: mocks.createIncome,
    add: (store) => store.addIncome('workspace-a', { categoryId: 'first' }, []),
    resultKey: 'income',
  },
  {
    name: 'expenses',
    useStore: useExpensesStore,
    create: mocks.createExpense,
    add: (store) => store.addExpense('workspace-a', { categoryId: 'first' }, []),
    resultKey: 'expense',
  },
]

const CONFIG = {
  schemaVersion: 1,
  setupCompleted: true,
  categories: { first: { enabled: true }, second: { enabled: true } },
}

describe.each(storeCases)('$name store model watch', ({ useStore, create, add, resultKey }) => {
  beforeEach(() => {
    setActivePinia(createPinia())
    create.mockReset()
    mocks.subscriptions.length = 0
    mocks.subscribeModelSection.mockReset().mockImplementation((workspaceId, section, handlers) => {
      const subscription = { workspaceId, section, handlers, stop: vi.fn() }
      mocks.subscriptions.push(subscription)
      return subscription.stop
    })
  })

  const settle = (index, items, config = CONFIG) => {
    const { handlers } = mocks.subscriptions[index]
    handlers.onConfig(config, true)
    handlers.onItems(items, true)
  }

  it('keeps every category from a single collection snapshot', async () => {
    const store = useStore()
    const ready = store.watchModel('workspace-a')
    settle(0, [
      { id: 'one', categoryId: 'second' },
      { id: 'two', categoryId: 'first' },
    ])
    await ready

    expect(store.itemsForCategory('first')).toEqual([{ id: 'two', categoryId: 'first' }])
    expect(store.itemsForCategory('second')).toEqual([{ id: 'one', categoryId: 'second' }])
    expect(store.modelStatus).toBe('ready')
    expect(store.loading).toBe(false)
  })

  it('shares one subscription between repeated requests of the same workspace', async () => {
    const store = useStore()
    const first = store.watchModel('workspace-a')
    const second = store.watchModel('workspace-a')
    settle(0, [])
    await Promise.all([first, second])

    expect(mocks.subscribeModelSection).toHaveBeenCalledTimes(1)
  })

  it('replaces the data and ignores events from the previous workspace', async () => {
    const store = useStore()
    const first = store.watchModel('workspace-a')
    const old = mocks.subscriptions[0]
    store.watchModel('workspace-b')
    expect(old.stop).toHaveBeenCalled()
    old.handlers.onConfig(CONFIG, true)
    old.handlers.onItems([{ id: 'stale', categoryId: 'first' }], true)
    settle(1, [{ id: 'fresh', categoryId: 'first' }])
    await first

    expect(store.watchedWorkspaceId).toBe('workspace-b')
    expect(store.itemsForCategory('first')).toEqual([{ id: 'fresh', categoryId: 'first' }])
  })

  it('applies a later snapshot (another member) to the live state', async () => {
    const store = useStore()
    const ready = store.watchModel('workspace-a')
    settle(0, [])
    await ready
    mocks.subscriptions[0].handlers.onItems([{ id: 'remote', categoryId: 'first' }], true)

    expect(store.itemsForCategory('first')).toEqual([{ id: 'remote', categoryId: 'first' }])
  })

  it('reports a failed subscription and recovers with a forced watch', async () => {
    const store = useStore()
    const ready = store.watchModel('workspace-a')
    mocks.subscriptions[0].handlers.onError(new Error('Temporary Firestore error'))
    await ready
    expect(store.modelStatus).toBe('error')
    expect(store.error).toBeTruthy()

    const retry = store.watchModel('workspace-a')
    settle(1, [])
    await retry

    expect(store.modelStatus).toBe('ready')
    expect(store.error).toBeNull()
  })

  it('does not duplicate an item the subscription already delivered before the mutation resolved', async () => {
    const item = { id: 'created', categoryId: 'first' }
    create.mockImplementationOnce(async () => {
      mocks.subscriptions[0].handlers.onItems([item], true)
      return { [resultKey]: item }
    })
    const store = useStore()
    const ready = store.watchModel('workspace-a')
    settle(0, [])
    await ready

    await add(store)

    expect(store.itemsForCategory('first')).toEqual([item])
  })

  it('does not apply a completed mutation to a newly selected workspace', async () => {
    let resolveMutation
    create.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveMutation = resolve
      }),
    )
    const store = useStore()
    const first = store.watchModel('workspace-a')
    settle(0, [])
    await first

    const mutation = add(store)
    store.watchModel('workspace-b')
    settle(1, [])
    resolveMutation({
      [resultKey]: { id: 'workspace-a-item', categoryId: 'first' },
    })
    await mutation

    expect(store.itemsForCategory('first')).toEqual([])
  })
})
