/** A document that cannot be confirmed (e.g. offline) fails instead of loading forever. */
const LOAD_TIMEOUT_MS = 20_000

/**
 * Live subscription to one document whose first result is also its load: `ready` resolves with it
 * and every later change reaches `onValue`. A missing document served only by the local cache is
 * ignored, because it cannot be told apart from one that has not been downloaded.
 *
 * `subscribe(next, fail)` returns its unsubscribe function and calls `next(value, metadata)` with
 * `{ exists, fromCache }`.
 */
export function watchDocument(subscribe, { onValue, onError }) {
  let stopped = false
  let unsubscribe = null
  let resolve
  let reject
  const ready = new Promise((onReady, onFailure) => {
    resolve = onReady
    reject = onFailure
  })
  // Callers that only keep the subscription alive do not await it.
  ready.catch(() => {})
  const timer = setTimeout(
    () => fail(new Error('The data could not be loaded completely')),
    LOAD_TIMEOUT_MS,
  )

  function stop() {
    stopped = true
    clearTimeout(timer)
    unsubscribe?.()
    // A superseded watch must not leave its callers waiting forever.
    resolve()
  }

  function fail(error) {
    if (stopped) return
    reject(error)
    stop()
    onError(error)
  }

  try {
    unsubscribe = subscribe((value, metadata) => {
      if (stopped || (!metadata.exists && metadata.fromCache)) return
      clearTimeout(timer)
      onValue(value, metadata)
      resolve()
    }, fail)
    if (stopped) unsubscribe?.()
  } catch (error) {
    fail(error)
  }

  return { ready, stop }
}
