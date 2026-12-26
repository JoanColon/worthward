import { ref } from 'vue'

/**
 * State of one configuration the client owns, for one workspace at a time: cached load and optimistic
 * saves, written one after the other. The demo workspace only changes in memory. What If, Your Strategy
 * and the Retirement scenarios share it.
 */
export function useWorkspaceConfig({ name, defaults, normalize, isMemoryOnly }) {
  const config = ref(normalize(defaults))
  const loading = ref(false)
  const saving = ref(false)
  const loadError = ref(null)
  const saveError = ref(null)
  const loadedWorkspaceId = ref(null)
  let requestId = 0
  let pendingSaves = 0
  let saveQueue = Promise.resolve()
  let saveRevision = 0
  let saveEpoch = 0
  let stateWorkspaceId = null
  // What a failed save goes back to, and the last revision each writer was asked for.
  let confirmed = config.value
  let latestByWriter = new Map()

  /** `read` returns the stored config. `null` when another request replaced this one. */
  async function load(workspaceId, read) {
    if (stateWorkspaceId !== workspaceId) {
      stateWorkspaceId = workspaceId
      config.value = normalize(defaults)
      loadedWorkspaceId.value = null
      resetSaveState()
    }
    const currentRequest = ++requestId
    loading.value = true
    loadError.value = null
    try {
      const value = await read()
      if (currentRequest !== requestId) return null
      config.value = value
      confirmed = value
      loadedWorkspaceId.value = workspaceId
      return config.value
    } catch (caughtError) {
      if (currentRequest === requestId) loadError.value = caughtError
      throw caughtError
    } finally {
      if (currentRequest === requestId) loading.value = false
    }
  }

  async function save(workspaceId, changes, writer) {
    if (
      !workspaceId ||
      stateWorkspaceId !== workspaceId ||
      loadedWorkspaceId.value !== workspaceId
    ) {
      throw new Error(`${name} configuration is not loaded for this workspace`)
    }
    const next = normalize({ ...config.value, ...changes })
    if (isMemoryOnly(workspaceId)) {
      config.value = next
      saveError.value = null
      return config.value
    }
    const revision = ++saveRevision
    const epoch = saveEpoch
    const latest = latestByWriter
    latest.set(writer, revision)
    config.value = next
    pendingSaves += 1
    saving.value = true
    saveError.value = null
    try {
      const request = saveQueue
        .catch(() => null)
        // A later save of the same document already holds these changes (dragging a slider).
        .then(() => (latest.get(writer) === revision ? writer(workspaceId, next) : null))
      saveQueue = request
      await request
      if (epoch !== saveEpoch || stateWorkspaceId !== workspaceId) return null
      if (latest.get(writer) === revision) confirmed = next
      return config.value
    } catch (caughtError) {
      if (epoch === saveEpoch && stateWorkspaceId === workspaceId) {
        saveError.value = caughtError
        if (revision === saveRevision) config.value = confirmed
      }
      throw caughtError
    } finally {
      if (epoch === saveEpoch) {
        pendingSaves -= 1
        saving.value = pendingSaves > 0
      }
    }
  }

  function reset() {
    requestId += 1
    stateWorkspaceId = null
    config.value = normalize(defaults)
    loading.value = false
    resetSaveState()
    loadError.value = null
    loadedWorkspaceId.value = null
  }

  function resetSaveState() {
    saveEpoch += 1
    pendingSaves = 0
    saveQueue = Promise.resolve()
    saveRevision += 1
    // Saves of the previous workspace keep their own map: a new one never cancels them.
    latestByWriter = new Map()
    confirmed = config.value
    saving.value = false
    saveError.value = null
  }

  return {
    config,
    loading,
    saving,
    loadError,
    saveError,
    loadedWorkspaceId,
    load,
    save,
    reset,
  }
}
