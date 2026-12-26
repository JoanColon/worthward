import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { DEFAULT_MONTE_CARLO_SEED } from '../../functions/shared/plan/monte-carlo-statistics.js'

function createMonteCarloWorker() {
  return new Worker(new URL('../workers/monte-carlo.worker.js', import.meta.url), {
    type: 'module',
  })
}

function createRandomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

/**
 * Lifecycle of a Monte Carlo run, of Your Strategy or Retirement Sustainability. Nothing is simulated until `open` or `runAgain`
 * is called. The last aggregated result is kept in memory and reused while `inputs` is unchanged;
 * any change to it discards the result and cancels the run in flight.
 *
 * `inputs` returns `{ workspaceId, memberId, simulation }`, where `simulation` holds the options of
 * the simulation and, for a retirement, `kind: 'retirement'` (see the worker). Workspace and member only take part in the invalidation key.
 */
export function useMonteCarloSimulation({
  inputs,
  createWorker = createMonteCarloWorker,
  createSeed = createRandomSeed,
}) {
  const status = ref('idle')
  const result = shallowRef(null)
  const key = computed(() => JSON.stringify(inputs()))
  let worker = null
  let resultKey = null
  let active = false

  function cancel() {
    worker?.terminate()
    worker = null
  }

  function fail(source, error) {
    if (source !== worker) return
    cancel()
    console.error('Monte Carlo simulation failed', error)
    status.value = 'error'
  }

  function run(seed) {
    cancel()
    const runKey = key.value
    status.value = 'running'
    try {
      worker = createWorker()
      const current = worker
      current.onmessage = ({ data }) => {
        if (current !== worker) return
        if (!data?.ok) return fail(current, data?.message)
        cancel()
        resultKey = runKey
        result.value = data.result
        status.value = 'ready'
      }
      current.onerror = (event) => fail(current, event)
      // Parsing the key yields a plain copy: reactive proxies cannot be structured-cloned.
      current.postMessage({ ...JSON.parse(runKey).simulation, seed })
    } catch (error) {
      cancel()
      console.error('Monte Carlo simulation could not start', error)
      status.value = 'error'
    }
  }

  function open() {
    active = true
    if (result.value && resultKey === key.value) {
      status.value = 'ready'
      return
    }
    run(DEFAULT_MONTE_CARLO_SEED)
  }

  function runAgain() {
    active = true
    run(createSeed())
  }

  function close() {
    active = false
    cancel()
    status.value = result.value ? 'ready' : 'idle'
  }

  watch(
    key,
    () => {
      cancel()
      result.value = null
      resultKey = null
      status.value = active ? 'stale' : 'idle'
    },
    { flush: 'sync' },
  )

  onScopeDispose(cancel)

  return { status, result, open, runAgain, close }
}
