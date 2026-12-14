import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const {
  createTrackedExpense,
  getExpenseTrackingPreferences,
  saveTrackingReconciliations,
  subscribeExpenseTrackingMonth,
} = vi.hoisted(() => ({
  createTrackedExpense: vi.fn(),
  getExpenseTrackingPreferences: vi.fn(),
  saveTrackingReconciliations: vi.fn(),
  subscribeExpenseTrackingMonth: vi.fn(),
}))

vi.mock('@/services/firebase/expense-tracking.service', () => ({
  createTrackedExpense,
  getExpenseTrackingPreferences,
  removeTrackedExpense: vi.fn(),
  saveTrackingReconciliations,
  subscribeExpenseTrackingMonth,
  updateTrackedExpense: vi.fn(),
}))

import { useExpenseTrackingStore } from '../../src/stores/expense-tracking-store'

const server = { exists: true, fromCache: false }
const trackingMonth = (period) => ({
  schemaVersion: 2,
  entries: [{ id: period, itemId: 'item-a', amount: 1 }],
  reconciliation: {},
})

describe('expense tracking store', () => {
  let subscriptions

  beforeEach(() => {
    setActivePinia(createPinia())
    getExpenseTrackingPreferences.mockReset()
    createTrackedExpense.mockReset()
    saveTrackingReconciliations.mockReset()
    subscriptions = []
    subscribeExpenseTrackingMonth.mockReset().mockImplementation((_, period, next) => {
      const unsubscribe = vi.fn()
      subscriptions.push({ next, unsubscribe })
      next(trackingMonth(period), server)
      return unsubscribe
    })
    getExpenseTrackingPreferences.mockResolvedValue({
      enabledSubcategories: ['groceries'],
    })
  })

  it('reads a selected month once and follows its changes', async () => {
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09')
    await store.load('workspace-a', '2026-09')
    subscriptions[0].next(trackingMonth('changed'), server)

    expect(subscribeExpenseTrackingMonth).toHaveBeenCalledTimes(1)
    expect(store.month.entries[0].id).toBe('changed')
    expect(store.loading).toBe(false)
  })

  it('moves the subscription with the month and reuses the preferences', async () => {
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09')
    await store.load('workspace-a', '2026-10')

    expect(subscriptions[0].unsubscribe).toHaveBeenCalled()
    expect(store.month.entries[0].id).toBe('2026-10')
    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(1)
  })

  it('releases the month of a workspace that is no longer available', async () => {
    const store = useExpenseTrackingStore()
    await store.load('workspace-a', '2026-09')

    store.stopWorkspace('workspace-b')
    expect(subscriptions[0].unsubscribe).not.toHaveBeenCalled()
    store.stopWorkspace('workspace-a')
    expect(subscriptions[0].unsubscribe).toHaveBeenCalled()
    expect(store.month).toBeNull()
  })

  it('reports a failed month and subscribes again on the next load', async () => {
    subscribeExpenseTrackingMonth.mockImplementationOnce((_, period, next, fail) => {
      queueMicrotask(() => fail(new Error('unavailable')))
      return vi.fn()
    })
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09')
    expect(store.error?.message).toBe('unavailable')
    expect(store.loading).toBe(false)

    await store.load('workspace-a', '2026-09')
    expect(store.error).toBeNull()
    expect(store.month.entries[0].id).toBe('2026-09')
  })

  it('reloads preferences after the expense model is invalidated', async () => {
    const store = useExpenseTrackingStore()

    await store.load('workspace-a', '2026-09')
    store.invalidatePreferences('workspace-a')
    await store.load('workspace-a', '2026-10')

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

  it('accepts a committed selection without a second read and ignores a different workspace', async () => {
    const store = useExpenseTrackingStore()
    await store.loadPreferences('workspace-a')
    store.acceptCommittedPreferences('workspace-a', ['groceries', 'fuel_charging'])
    expect(store.enabledSubcategories).toEqual(['groceries', 'fuel_charging'])
    expect(getExpenseTrackingPreferences).toHaveBeenCalledTimes(1)
    store.acceptCommittedPreferences('workspace-b', [])
    expect(store.enabledSubcategories).toHaveLength(2)
  })

  it('forwards a review atomically and preserves cached data after a stale failure', async () => {
    const store = useExpenseTrackingStore()
    await store.load('workspace-a', '2026-10')
    const expected = { items: [] }
    saveTrackingReconciliations.mockRejectedValueOnce(new Error('stale-review-preview'))
    await expect(
      store.saveReconciliations('workspace-a', '2026-10', { 'item-a': 'tracked' }, expected, [
        'item-a',
      ]),
    ).rejects.toThrow('stale-review-preview')
    expect(store.month.entries[0].id).toBe('2026-10')
    expect(store.saving).toBe(false)
    saveTrackingReconciliations.mockResolvedValueOnce()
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
