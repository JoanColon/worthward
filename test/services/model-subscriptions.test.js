import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ onSnapshot: vi.fn(), listeners: [] }))

vi.mock('firebase/firestore', () => ({
  collection: (_db, ...path) => ({ kind: 'collection', path: path.join('/') }),
  doc: (_db, ...path) => ({ kind: 'doc', path: path.join('/') }),
  onSnapshot: mocks.onSnapshot,
}))
vi.mock('@/firebase/firebase', () => ({ db: {} }))

import { subscribeModelSection } from '../../src/services/firebase/model-subscriptions.service'

describe('model section subscription', () => {
  beforeEach(() => {
    mocks.listeners.length = 0
    mocks.onSnapshot.mockReset().mockImplementation((reference, onNext, onError) => {
      const stop = vi.fn()
      mocks.listeners.push({ reference, onNext, onError, stop })
      return stop
    })
  })

  it('opens exactly one config and one collection listener per section and stops both', () => {
    const stop = subscribeModelSection('workspace-a', 'income', {
      onConfig: vi.fn(),
      onItems: vi.fn(),
      onError: vi.fn(),
    })

    expect(mocks.listeners.map(({ reference }) => reference.path)).toEqual([
      'workspaces/workspace-a/modelConfig/income',
      'workspaces/workspace-a/modelIncome',
    ])
    stop()
    expect(
      mocks.listeners.every(({ stop: stopListener }) => stopListener.mock.calls.length === 1),
    ).toBe(true)
  })

  it('delivers documents with their IDs, defaults for a missing config and settled flags', () => {
    const onConfig = vi.fn()
    const onItems = vi.fn()
    subscribeModelSection('workspace-a', 'expenses', { onConfig, onItems, onError: vi.fn() })
    const [config, items] = mocks.listeners

    config.onNext({ exists: () => false, metadata: { fromCache: false } })
    config.onNext({ exists: () => false, metadata: { fromCache: true } })
    config.onNext({
      exists: () => true,
      data: () => ({ categories: {} }),
      metadata: { fromCache: true },
    })
    items.onNext({ empty: true, docs: [], metadata: { fromCache: true } })
    items.onNext({ empty: true, docs: [], metadata: { fromCache: false } })
    items.onNext({
      empty: false,
      docs: [{ id: 'a', data: () => ({ categoryId: 'food' }) }],
      metadata: { fromCache: true },
    })

    expect(onConfig.mock.calls.map(([, settled]) => settled)).toEqual([true, false, true])
    expect(onConfig.mock.calls[0][0]).toMatchObject({ setupCompleted: false, categories: {} })
    expect(onItems.mock.calls.map(([, settled]) => settled)).toEqual([false, true, true])
    expect(onItems.mock.calls[2][0]).toEqual([{ id: 'a', categoryId: 'food' }])
  })

  it('rejects an unknown section', () => {
    expect(() => subscribeModelSection('workspace-a', 'whatIf', {})).toThrow(
      'A valid model section is required',
    )
  })
})
