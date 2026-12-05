import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const { getCategoryExpenses, getExpensesConfig, mutateExpensePlanning } = vi.hoisted(() => ({
  getCategoryExpenses: vi.fn(),
  getExpensesConfig: vi.fn(),
  mutateExpensePlanning: vi.fn(),
}))

vi.mock('@/services/firebase/financial-model-mutations.service', () => ({ mutateExpensePlanning }))

vi.mock('@/services/firebase/expenses.service', () => ({
  createExpense: vi.fn(),
  deleteExpense: vi.fn(),
  deleteExpenseCategory: vi.fn(),
  getCategoryExpenses,
  getExpensesConfig,
  saveExpensesSetup: vi.fn(),
  updateExpense: vi.fn(),
  updateExpensesCategories: vi.fn(),
}))

import { useExpensesStore } from '../../src/stores/expenses-store'

describe('expenses store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    getCategoryExpenses.mockReset()
    getExpensesConfig.mockReset()
    mutateExpensePlanning.mockReset()
    getExpensesConfig.mockResolvedValue({
      schemaVersion: 1,
      setupCompleted: true,
      categories: {
        food: { enabled: true },
        housing: { enabled: true },
      },
    })
  })

  it('keeps every category when parallel requests finish out of order', async () => {
    const pending = new Map()
    getCategoryExpenses.mockImplementation(
      (_workspaceId, categoryId) =>
        new Promise((resolve) => {
          pending.set(categoryId, resolve)
        }),
    )
    const store = useExpensesStore()

    await store.loadConfig('workspace-a')
    const foodRequest = store.loadCategory('workspace-a', 'food')
    const housingRequest = store.loadCategory('workspace-a', 'housing')
    await vi.waitFor(() => expect(pending.size).toBe(2))

    pending.get('housing')([{ id: 'rent', categoryId: 'housing' }])
    await housingRequest
    pending.get('food')([{ id: 'groceries', categoryId: 'food' }])
    await foodRequest

    expect(store.itemsForCategory('food')).toEqual([{ id: 'groceries', categoryId: 'food' }])
    expect(store.itemsForCategory('housing')).toEqual([{ id: 'rent', categoryId: 'housing' }])
    expect(store.categoryLoading).toBe(false)
  })

  it('retries the same workspace after a config load fails', async () => {
    getExpensesConfig.mockRejectedValueOnce(new Error('Temporary Firestore error'))
    const store = useExpensesStore()

    await store.loadConfig('workspace-a')
    await store.loadConfig('workspace-a')

    expect(getExpensesConfig).toHaveBeenCalledTimes(2)
    expect(store.error).toBeNull()
    expect(store.config).toEqual(expect.objectContaining({ setupCompleted: true }))
  })

  it('invalidates a previous successful load when a forced reload fails', async () => {
    const store = useExpensesStore()
    await store.loadConfig('workspace-a')
    getExpensesConfig.mockRejectedValueOnce(new Error('Temporary Firestore error'))

    await store.loadConfig('workspace-a', true)
    await store.loadConfig('workspace-a')

    expect(getExpensesConfig).toHaveBeenCalledTimes(3)
    expect(store.error).toBeNull()
  })

  it('updates config and categories from one committed onboarding response, including zero', async () => {
    const store = useExpensesStore()
    await store.loadConfig('workspace-a')
    const config = { setupCompleted: true, categories: { food: { enabled: true } } }
    const expenses = [{ id: 'zero', categoryId: 'food', estimate: { amount: 0 } }]
    mutateExpensePlanning.mockResolvedValue({ config, expenses })
    const categoryIds = ['food']
    await store.completeSetup('workspace-a', categoryIds)
    expect(mutateExpensePlanning).toHaveBeenCalledWith(
      'workspace-a',
      'setupExpenses',
      { categoryIds },
      undefined,
    )
    expect(store.itemsForCategory('food')).toEqual(expenses)
    expect(store.config).toEqual(config)
  })

  it('does not repopulate the store when reset while an operation is pending', async () => {
    const store = useExpensesStore()
    await store.loadConfig('workspace-a')
    let resolve
    mutateExpensePlanning.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const pending = store.planMutation('workspace-a', 'archiveExpense', null, 'item')
    store.reset()
    resolve({ config: { categories: {} }, expenses: [] })
    await pending
    expect(store.config).toBeNull()
  })

  it('does not let an older category read overwrite the committed plan', async () => {
    const store = useExpensesStore()
    await store.loadConfig('workspace-a')
    let resolve
    getCategoryExpenses.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const loading = store.loadCategory('workspace-a', 'food')
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    const expenses = [{ id: 'fresh', categoryId: 'food' }]
    mutateExpensePlanning.mockResolvedValue({
      config: { categories: { food: { enabled: true } } },
      expenses,
    })
    await store.planMutation('workspace-a', 'breakdownExpense', {}, 'original')
    resolve([{ id: 'stale', categoryId: 'food' }])
    await loading
    expect(store.itemsForCategory('food')).toEqual(expenses)
    expect(store.categoryLoading).toBe(false)
  })
})
