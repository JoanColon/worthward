import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const {
  createTrackedExpense,
  getExpenseTrackingMonth,
  getExpenseTrackingPreferences,
  getExpenseTrackingYear,
  saveTrackingReconciliations,
} = vi.hoisted(() => ({
  createTrackedExpense: vi.fn(),
  getExpenseTrackingMonth: vi.fn(),
  getExpenseTrackingPreferences: vi.fn(),
  getExpenseTrackingYear: vi.fn(),
  saveTrackingReconciliations: vi.fn(),
}))

vi.mock('@/services/firebase/expense-tracking.service', () => ({
  createTrackedExpense,
  getExpenseTrackingMonth,
  getExpenseTrackingPreferences,
  getExpenseTrackingYear,
  removeTrackedExpense: vi.fn(),
  saveTrackingReconciliations,
  updateTrackedExpense: vi.fn(),
}))

import { useExpenseTrackingStore } from '../../src/stores/expense-tracking-store'

describe('expense tracking store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    getExpenseTrackingMonth.mockReset()
    getExpenseTrackingPreferences.mockReset()
    getExpenseTrackingYear.mockReset()
    createTrackedExpense.mockReset()
    saveTrackingReconciliations.mockReset()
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

  it('refreshes preferences from the server after atomic configuration', async () => {
    const store = useExpenseTrackingStore()
    await store.loadPreferences('workspace-a')

    getExpenseTrackingPreferences.mockResolvedValue({
      enabledSubcategories: ['groceries', 'fuel_charging'],
    })
    await store.loadPreferences('workspace-a', true)
    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(2)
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

  it('accepts a committed selection without a second read and ignores a different workspace', async () => {
    const store = useExpenseTrackingStore()
    await store.loadPreferences('workspace-a')
    store.acceptCommittedPreferences('workspace-a', ['groceries', 'fuel_charging'])
    expect(store.enabledSubcategories).toEqual(['groceries', 'fuel_charging'])
    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(1)
    store.acceptCommittedPreferences('workspace-b', [])
    expect(store.enabledSubcategories).toHaveLength(2)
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

  it('forwards a review atomically and preserves cached data after a stale failure', async () => {
    const store = useExpenseTrackingStore()
    await store.load('workspace-a', '2026-10', true)
    const expected = { items: [] }
    saveTrackingReconciliations.mockRejectedValueOnce(new Error('stale-review-preview'))
    await expect(
      store.saveReconciliations('workspace-a', '2026-10', { 'item-a': 'tracked' }, expected, [
        'item-a',
      ]),
    ).rejects.toThrow('stale-review-preview')
    expect(store.month.entries[0].id).toBe('2026-10')
    expect(store.saving).toBe(false)
    const committed = {
      schemaVersion: 2,
      entries: [],
      reconciliation: { 'item-a': { decision: 'tracked', status: 'reviewed' } },
    }
    saveTrackingReconciliations.mockResolvedValueOnce(committed)
    await store.saveReconciliations('workspace-a', '2026-10', { 'item-a': 'tracked' }, expected, [
      'item-a',
    ])
    expect(saveTrackingReconciliations).toHaveBeenLastCalledWith(
      'workspace-a',
      '2026-10',
      { 'item-a': 'tracked' },
      expected,
      ['item-a'],
    )
    expect(store.month).toEqual(committed)
  })

  it('rejects duplicate submits while a mutation is pending', async () => {
    const store = useExpenseTrackingStore()
    let finish
    createTrackedExpense.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const first = store.add('workspace-a', '2026-09', 'groceries', {}, [])
    await expect(store.add('workspace-a', '2026-09', 'groceries', {}, [])).rejects.toThrow(
      'in progress',
    )
    expect(createTrackedExpense).toHaveBeenCalledTimes(1)
    finish({ schemaVersion: 2, entries: [], reconciliation: {} })
    await first
    expect(store.saving).toBe(false)
  })

  it('does not release a newer workspace mutation when an old request finishes after reset', async () => {
    const store = useExpenseTrackingStore()
    let finishOld, finishNew
    createTrackedExpense.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve
        }),
    )
    createTrackedExpense.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishNew = resolve
        }),
    )
    const first = store.add('workspace-a', '2026-09', 'groceries', {}, [])
    store.reset()
    const second = store.add('workspace-b', '2026-09', 'groceries', {}, [])
    finishOld({ schemaVersion: 2, entries: [], reconciliation: {} })
    await first
    expect(store.saving).toBe(true)
    finishNew({ schemaVersion: 2, entries: [], reconciliation: {} })
    await second
    expect(store.saving).toBe(false)
  })
})
