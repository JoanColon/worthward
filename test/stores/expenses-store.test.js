import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const { handlersRef, mutateExpensePlanning } = vi.hoisted(() => ({
  handlersRef: { current: null },
  mutateExpensePlanning: vi.fn(),
}))

vi.mock('@/services/firebase/model-subscriptions.service', () => ({
  subscribeModelSection: (_workspaceId, _section, handlers) => {
    handlersRef.current = handlers
    return vi.fn()
  },
}))

vi.mock('@/services/firebase/financial-model-mutations.service', () => ({ mutateExpensePlanning }))

vi.mock('@/services/firebase/expenses.service', () => ({
  createExpense: vi.fn(),
  deleteExpense: vi.fn(),
  deleteExpenseCategory: vi.fn(),
  saveExpensesSetup: vi.fn(),
  updateExpense: vi.fn(),
  updateExpensesCategories: vi.fn(),
}))

import { useExpensesStore } from '../../src/stores/expenses-store'

describe('expenses store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mutateExpensePlanning.mockReset()
    handlersRef.current = null
  })

  async function watch(store, items = []) {
    const ready = store.watchModel('workspace-a')
    handlersRef.current.onConfig(
      {
        schemaVersion: 1,
        setupCompleted: true,
        categories: { food: { enabled: true }, housing: { enabled: true } },
      },
      true,
    )
    handlersRef.current.onItems(items, true)
    await ready
  }

  it('updates config and categories from one committed onboarding response, including zero', async () => {
    const store = useExpensesStore()
    await watch(store)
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
    await watch(store)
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

  it('keeps the committed plan when an older snapshot arrives afterwards only as a newer one', async () => {
    const store = useExpensesStore()
    await watch(store)
    const expenses = [{ id: 'fresh', categoryId: 'food' }]
    mutateExpensePlanning.mockResolvedValue({
      config: { categories: { food: { enabled: true } } },
      expenses,
    })
    await store.planMutation('workspace-a', 'breakdownExpense', {}, 'original')
    expect(store.itemsForCategory('food')).toEqual(expenses)

    handlersRef.current.onItems([{ id: 'remote', categoryId: 'food' }], true)
    expect(store.itemsForCategory('food')).toEqual([{ id: 'remote', categoryId: 'food' }])
  })
})
