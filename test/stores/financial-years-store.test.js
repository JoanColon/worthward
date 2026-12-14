import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const { ensureFinancialYear, subscribeFinancialYear } = vi.hoisted(() => ({
  ensureFinancialYear: vi.fn(),
  subscribeFinancialYear: vi.fn(),
}))

vi.mock('@/services/firebase/financial-years.service', () => ({
  ensureFinancialYear,
  subscribeFinancialYear,
}))

import {
  currentFinancialMonth,
  currentFinancialYear,
} from '../../functions/shared/positions/annual-projection.js'
import { useFinancialYearsStore } from '../../src/stores/financial-years-store'

const year = currentFinancialYear()
const month = currentFinancialMonth()
const server = { exists: true, fromCache: false }
const openYear = { id: String(year), months: { [month]: {} } }
const emptyYear = { id: String(year), months: {} }

/** Every subscription delivers `value` at once and can be driven afterwards. */
function deliver(value, metadata = server) {
  const subscriptions = []
  subscribeFinancialYear.mockImplementation((workspaceId, watchedYear, next, fail) => {
    const unsubscribe = vi.fn()
    subscriptions.push({ workspaceId, year: watchedYear, next, fail, unsubscribe })
    next(value, metadata)
    return unsubscribe
  })
  return subscriptions
}

describe('financial years store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    ensureFinancialYear.mockReset().mockResolvedValue({})
    subscribeFinancialYear.mockReset()
  })

  it('loads and keeps a year through one subscription', async () => {
    const subscriptions = deliver(openYear)
    const store = useFinancialYearsStore()

    await expect(store.load('workspace-a', year)).resolves.toEqual(openYear)
    await store.load('workspace-a', year)
    subscriptions[0].next({ ...openYear, status: 'active' }, server)

    expect(subscribeFinancialYear).toHaveBeenCalledTimes(1)
    expect(store.get('workspace-a', year).status).toBe('active')
    expect(ensureFinancialYear).not.toHaveBeenCalled()
  })

  it('keeps past years live next to the current one', async () => {
    const subscriptions = deliver(openYear)
    const store = useFinancialYearsStore()

    await store.load('workspace-a', year)
    await store.load('workspace-a', year - 1)

    expect(subscribeFinancialYear).toHaveBeenCalledTimes(2)
    expect(subscriptions[0].unsubscribe).not.toHaveBeenCalled()
  })

  it('releases the subscriptions of the previous workspace', async () => {
    const subscriptions = deliver(openYear)
    const store = useFinancialYearsStore()

    await store.load('workspace-a', year)
    await store.load('workspace-b', year)

    expect(subscriptions[0].unsubscribe).toHaveBeenCalled()
    expect(subscriptions[1].unsubscribe).not.toHaveBeenCalled()
  })

  it('asks the backend once for an open month the server says is missing', async () => {
    deliver(emptyYear)
    const store = useFinancialYearsStore()

    await store.load('workspace-a', year)
    await store.load('workspace-a', year)

    expect(ensureFinancialYear).toHaveBeenCalledTimes(1)
    expect(ensureFinancialYear).toHaveBeenCalledWith('workspace-a', year)
  })

  it('does not ask from a cached snapshot or for a past year', async () => {
    deliver(emptyYear, { exists: true, fromCache: true })
    const store = useFinancialYearsStore()
    await store.load('workspace-a', year)
    deliver(emptyYear)
    await store.load('workspace-a', year - 1)

    expect(ensureFinancialYear).not.toHaveBeenCalled()
  })

  it('asks again on a later load when the request failed', async () => {
    deliver(emptyYear)
    ensureFinancialYear.mockRejectedValueOnce(new Error('unavailable'))
    const store = useFinancialYearsStore()

    await store.load('workspace-a', year)
    await Promise.resolve()
    await store.load('workspace-a', year)

    expect(ensureFinancialYear).toHaveBeenCalledTimes(2)
    expect(store.get('workspace-a', year)).toEqual(emptyYear)
  })

  it('rejects a failed load and subscribes again on the next one', async () => {
    const failure = new Error('unavailable')
    subscribeFinancialYear.mockImplementationOnce((workspaceId, watchedYear, next, fail) => {
      queueMicrotask(() => fail(failure))
      return vi.fn()
    })
    const store = useFinancialYearsStore()

    await expect(store.load('workspace-a', year)).rejects.toThrow('unavailable')
    deliver(openYear)
    await expect(store.load('workspace-a', year)).resolves.toEqual(openYear)
  })

  it('never asks the backend to create the frozen demo period', async () => {
    deliver(null, { exists: false, fromCache: false })
    const store = useFinancialYearsStore()

    await store.load('worthward_demo', 2040)

    expect(subscribeFinancialYear.mock.calls[0].slice(0, 2)).toEqual(['worthward_demo', 2026])
    expect(ensureFinancialYear).not.toHaveBeenCalled()
  })
})
