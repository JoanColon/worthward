import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ onSnapshot: vi.fn(), listeners: [] }))

vi.mock('firebase/firestore', () => ({
  collection: (_db, ...path) => ({ kind: 'collection', path: path.join('/') }),
  doc: (_db, ...path) => ({ kind: 'doc', path: path.join('/') }),
  onSnapshot: mocks.onSnapshot,
}))
vi.mock('@/firebase/firebase', () => ({ db: {} }))

import { subscribeModelSection } from '../../src/services/firebase/model-subscriptions.service'
import { createModelWatch } from '../../src/stores/model-watch'

const cached = (extra = {}) => ({ fromCache: true, hasPendingWrites: false, ...extra })
const server = (extra = {}) => ({ fromCache: false, hasPendingWrites: false, ...extra })
const collectionSnapshot = (ids, metadata, changes = ids.length) => ({
  empty: ids.length === 0,
  docs: ids.map((id) => ({ id, data: () => ({ categoryId: 'food' }) })),
  docChanges: () => Array.from({ length: changes }),
  metadata,
})
const configSnapshot = (data, metadata) => ({
  exists: () => data != null,
  data: () => data,
  metadata,
})

describe('model section subscription', () => {
  let config
  let items

  beforeEach(() => {
    mocks.listeners.length = 0
    mocks.onSnapshot.mockReset().mockImplementation((reference, options, onNext, onError) => {
      const stop = vi.fn()
      mocks.listeners.push({ reference, options, onNext, onError, stop })
      return stop
    })
  })

  function subscribe(handlers = {}) {
    const onConfig = vi.fn()
    const onItems = vi.fn()
    const stop = subscribeModelSection('workspace-a', 'expenses', {
      onConfig,
      onItems,
      onError: vi.fn(),
      ...handlers,
    })
    ;[config, items] = mocks.listeners
    return { onConfig, onItems, stop }
  }

  it('opens exactly one config and one collection listener per section and stops both', () => {
    const { stop } = subscribe()

    expect(mocks.listeners.map(({ reference }) => reference.path)).toEqual([
      'workspaces/workspace-a/modelConfig/expenses',
      'workspaces/workspace-a/modelExpenses',
    ])
    stop()
    expect(
      mocks.listeners.every(({ stop: stopListener }) => stopListener.mock.calls.length === 1),
    ).toBe(true)
  })

  it('listens to metadata changes so the server confirmation of a cached snapshot arrives', () => {
    subscribe()

    expect(mocks.listeners.map(({ options }) => options)).toEqual([
      { includeMetadataChanges: true },
      { includeMetadataChanges: true },
    ])
  })

  it('delivers documents with their IDs, defaults for a missing config and settled flags', () => {
    const { onConfig, onItems } = subscribe()

    config.onNext(configSnapshot(null, server()))
    config.onNext(configSnapshot(null, cached()))
    config.onNext(configSnapshot({ categories: {} }, cached()))
    items.onNext(collectionSnapshot([], cached(), 0))
    items.onNext(collectionSnapshot([], server(), 0))
    items.onNext(collectionSnapshot(['a'], cached()))

    expect(onConfig.mock.calls.map(([, settled]) => settled)).toEqual([true, false, true])
    expect(onConfig.mock.calls[0][0]).toMatchObject({ setupCompleted: false, categories: {} })
    expect(onItems.mock.calls.map(([, settled]) => settled)).toEqual([false, true, true])
    expect(onItems.mock.calls[2][0]).toEqual([{ id: 'a', categoryId: 'food' }])
  })

  it('settles an empty collection when the server confirms what the empty cache showed', () => {
    const { onItems } = subscribe()

    items.onNext(collectionSnapshot([], cached(), 0))
    items.onNext(collectionSnapshot([], server(), 0))

    expect(onItems.mock.calls).toEqual([
      [[], false],
      [[], true],
    ])
  })

  it('accepts a non-empty cache, then receives the documents the cache lacked', () => {
    const { onItems } = subscribe()

    items.onNext(collectionSnapshot(['a'], cached()))
    items.onNext(collectionSnapshot(['a', 'b', 'c'], server(), 2))

    expect(
      onItems.mock.calls.map(([docs, settled]) => [docs.map(({ id }) => id), settled]),
    ).toEqual([
      [['a'], true],
      [['a', 'b', 'c'], true],
    ])
  })

  it('ignores events that only change metadata', () => {
    const { onConfig, onItems } = subscribe()

    items.onNext(collectionSnapshot(['a'], cached()))
    items.onNext(collectionSnapshot(['a'], server(), 0))
    items.onNext(collectionSnapshot(['a'], server({ hasPendingWrites: true }), 0))
    config.onNext(configSnapshot({ categories: { food: {} } }, cached()))
    config.onNext(configSnapshot({ categories: { food: {} } }, server()))
    config.onNext(configSnapshot({ categories: { food: {} } }, server({ hasPendingWrites: true })))

    expect(onItems).toHaveBeenCalledTimes(1)
    expect(onConfig).toHaveBeenCalledTimes(1)

    config.onNext(configSnapshot({ categories: { food: {}, rent: {} } }, server()))
    items.onNext(collectionSnapshot(['a', 'b'], server(), 1))

    expect(onConfig).toHaveBeenCalledTimes(2)
    expect(onItems).toHaveBeenCalledTimes(2)
  })

  it('does not recompute the model when only metadata changes after it was loaded', () => {
    const apply = vi.fn()
    const watch = createModelWatch('expenses')
    void watch.start('workspace-a', { apply, onError: vi.fn() })
    ;[config, items] = mocks.listeners.slice(-2)

    config.onNext(configSnapshot({ categories: {} }, cached()))
    items.onNext(collectionSnapshot([], cached(), 0))
    expect(apply).not.toHaveBeenCalled()

    items.onNext(collectionSnapshot([], server(), 0))
    expect(apply).toHaveBeenCalledTimes(1)

    items.onNext(collectionSnapshot([], server({ hasPendingWrites: true }), 0))
    config.onNext(configSnapshot({ categories: {} }, server()))
    expect(apply).toHaveBeenCalledTimes(1)
    watch.stop()
  })

  it('rejects an unknown section', () => {
    expect(() => subscribeModelSection('workspace-a', 'whatIf', {})).toThrow(
      'A valid model section is required',
    )
  })
})
