import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const {
  createTrackedExpense,
  getExpenseTrackingMonth,
  getExpenseTrackingPreferences,
  getExpenseTrackingYear,
  saveExpenseTrackingPreferences,
} = vi.hoisted(() => ({
  createTrackedExpense: vi.fn(),
  getExpenseTrackingMonth: vi.fn(),
  getExpenseTrackingPreferences: vi.fn(),
  getExpenseTrackingYear: vi.fn(),
  saveExpenseTrackingPreferences: vi.fn(),
}))

vi.mock('@/services/firebase/expense-tracking.service', () => ({
  createTrackedExpense,
  getExpenseTrackingMonth,
  getExpenseTrackingPreferences,
  getExpenseTrackingYear,
  removeTrackedExpense: vi.fn(),
  saveExpenseTrackingPreferences,
  saveTrackingReconciliation: vi.fn(),
  saveTrackingReconciliations: vi.fn(),
  updateTrackedExpense: vi.fn(),
}))

import { useExpenseTrackingStore } from '../../src/stores/expense-tracking-store'

describe('expense tracking store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    getExpenseTrackingMonth.mockReset()
    getExpenseTrackingPreferences.mockReset()
    getExpenseTrackingYear.mockReset()
    saveExpenseTrackingPreferences.mockReset()
    createTrackedExpense.mockReset()
    getExpenseTrackingMonth.mockImplementation(async (_, period) => ({
      schemaVersion: 2,
      entries: [{ id: period, itemId: 'item-a', amount: 1 }],
      reconciliation: {},
    }))
    getExpenseTrackingPreferences.mockResolvedValue({
      enabledSubcategories: ['groceries'],
    })
    getExpenseTrackingYear.mockImplementation(async (_, year) => ({
      '01': {
        schemaVersion: 2,
        entries: [{ id: String(year), itemId: 'item-a', amount: 1 }],
        reconciliation: {},
      },
    }))
    saveExpenseTrackingPreferences.mockImplementation(async (_, subcategoryIds) => subcategoryIds)
  })

  it('reuses workspace preferences while loading different months', async () => {
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09', true)
    await store.load('workspace-a', '2026-10', true)
    await store.load('workspace-a', '2026-11', true)

    expect(getExpenseTrackingMonth).toHaveBeenCalledTimes(3)
    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(1)
  })

  it('reloads preferences after the expense model is invalidated', async () => {
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09', true)
    store.invalidatePreferences('workspace-a')
    await store.load('workspace-a', '2026-10', true)

    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(2)
  })

  it('adds a subcategory to the tracker when its tracking preference is enabled', async () => {
    const store = useExpenseTrackingStore()
    await store.loadPreferences('workspace-a')

    await store.savePreferences('workspace-a', ['groceries', 'fuel_charging'])

    expect(saveExpenseTrackingPreferences).toHaveBeenCalledWith('workspace-a', [
      'groceries',
      'fuel_charging',
    ])
    expect(store.enabledSubcategories).toEqual(['groceries', 'fuel_charging'])
  })

  it('loads and caches the selected tracking year independently from the active month', async () => {
    const store = useExpenseTrackingStore()

    await store.loadYear('workspace-a', 2026)
    await store.loadYear('workspace-a', 2026)
    await store.loadYear('workspace-a', 2027)

    expect(getExpenseTrackingYear).toHaveBeenCalledTimes(2)
    expect(store.yearMonths['01'].entries[0].id).toBe('2027')
  })

  it('ignores a completed mutation after the user has moved to another month', async () => {
    const store = useExpenseTrackingStore()
    let resolveMutation
    createTrackedExpense.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMutation = resolve
        }),
    )

    await store.load('workspace-a', '2026-09', true)
    const mutation = store.add('workspace-a', '2026-09', 'groceries', {}, [])
    await store.load('workspace-a', '2026-10', true)
    resolveMutation({
      schemaVersion: 2,
      entries: [{ id: '2026-09', itemId: 'item-a', amount: 1 }],
      reconciliation: {},
    })
    await mutation

    expect(store.month.entries[0].id).toBe('2026-10')
  })

  it('breaks a subcategory total down by expense item', async () => {
    getExpenseTrackingMonth.mockResolvedValue({
      schemaVersion: 2,
      reconciliation: {},
      entries: [
        { id: 'entry-a', itemId: 'netflix', amount: 18 },
        { id: 'entry-b', itemId: 'spotify', amount: 12 },
        { id: 'entry-c', itemId: 'netflix', amount: 5 },
      ],
    })
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-10', true)

    expect(store.totalForItem('netflix')).toBe(23)
    expect(store.totalForItem('spotify')).toBe(12)
  })
})
