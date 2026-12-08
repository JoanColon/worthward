import { subscribeModelSection } from '@/services/firebase/model-subscriptions.service'

/**
 * Owns the single live subscription of one Financial Model section for one workspace. The store
 * keeps all state; this helper only guarantees one subscription per section, ignores events from
 * a superseded workspace, and calls `apply` once both the config and the collection are settled.
 */
/** An unsettled watch (e.g. offline without a complete cache) fails instead of loading forever. */
const MODEL_LOAD_TIMEOUT_MS = 20_000

export function createModelWatch(section, { timeoutMs = MODEL_LOAD_TIMEOUT_MS } = {}) {
  let active = null

  function start(workspaceId, { apply, onError }) {
    stop()
    const entry = {
      workspaceId,
      config: null,
      items: null,
      stop: null,
      promise: null,
      timer: null,
      settle: null,
    }
    active = entry
    const isLive = () => active === entry
    entry.promise = new Promise((resolve) => {
      entry.settle = resolve
      const publish = () => {
        if (!entry.config || !entry.items) return
        clearTimeout(entry.timer)
        apply({ config: entry.config, items: entry.items })
        resolve()
      }
      const fail = (error) => {
        if (!isLive()) return
        clearTimeout(entry.timer)
        entry.stop?.()
        onError(error)
        resolve()
      }
      entry.timer = setTimeout(
        () => fail(new Error('The financial model could not be loaded completely')),
        timeoutMs,
      )
      try {
        entry.stop = subscribeModelSection(workspaceId, section, {
          onConfig: (config, settled) => {
            if (!isLive() || !settled) return
            entry.config = config
            publish()
          },
          onItems: (items, settled) => {
            if (!isLive() || !settled) return
            entry.items = items
            publish()
          },
          onError: fail,
        })
      } catch (error) {
        fail(error)
      }
    })
    return entry.promise
  }

  function stop() {
    clearTimeout(active?.timer)
    active?.stop?.()
    // A superseded watch must not leave its callers waiting forever.
    active?.settle?.()
    active = null
  }

  return {
    start,
    stop,
    ready: () => active?.promise ?? Promise.resolve(),
  }
}

/** Groups source documents by category, keeping every configured category (possibly empty). */
export function groupModelItems(items, config) {
  const byCategory = Object.fromEntries(
    Object.keys(config?.categories || {}).map((categoryId) => [categoryId, []]),
  )
  for (const item of items) (byCategory[item.categoryId] ||= []).push(item)
  return byCategory
}
