import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { subscribeModelSection } = vi.hoisted(() => ({ subscribeModelSection: vi.fn() }))
vi.mock('@/services/firebase/model-subscriptions.service', () => ({ subscribeModelSection }))

import { createModelWatch } from '../../src/stores/model-watch'

describe('model watch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    subscribeModelSection.mockReset().mockReturnValue(vi.fn())
  })
  afterEach(() => vi.useRealTimers())

  it('fails instead of loading forever when the section never settles', async () => {
    const watch = createModelWatch('assets', { timeoutMs: 1000 })
    const apply = vi.fn()
    const onError = vi.fn()
    const unsubscribe = vi.fn()
    subscribeModelSection.mockReturnValue(unsubscribe)

    const ready = watch.start('workspace-a', { apply, onError })
    await vi.advanceTimersByTimeAsync(1000)
    await ready

    expect(apply).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('does not time out once the section is settled', async () => {
    const watch = createModelWatch('assets', { timeoutMs: 1000 })
    const apply = vi.fn()
    const onError = vi.fn()
    subscribeModelSection.mockImplementation((_id, _section, handlers) => {
      handlers.onConfig({ categories: {} }, true)
      handlers.onItems([], true)
      return vi.fn()
    })

    await watch.start('workspace-a', { apply, onError })
    await vi.advanceTimersByTimeAsync(5000)

    expect(apply).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('ignores a stale timeout after the watch moved to another workspace', async () => {
    const watch = createModelWatch('assets', { timeoutMs: 1000 })
    const onError = vi.fn()
    watch.start('workspace-a', { apply: vi.fn(), onError })
    watch.start('workspace-b', { apply: vi.fn(), onError: vi.fn() })
    await vi.advanceTimersByTimeAsync(1000)

    expect(onError).not.toHaveBeenCalled()
  })
})
