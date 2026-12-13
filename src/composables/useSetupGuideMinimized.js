import { ref, watch } from 'vue'

const STORAGE_PREFIX = 'worthward:setup-guide-minimized:'

/**
 * Remembers on this device whether the informational setup guide is minimized for a workspace.
 * Storage failures (private mode, quota) fall back to in-memory state.
 */
export function useSetupGuideMinimized(workspaceId) {
  const minimized = ref(read(workspaceId()))
  watch(workspaceId, (id) => {
    minimized.value = read(id)
  })
  watch(minimized, (value) => write(workspaceId(), value))
  return minimized
}

function read(workspaceId) {
  try {
    return localStorage.getItem(STORAGE_PREFIX + workspaceId) === '1'
  } catch {
    return false
  }
}

function write(workspaceId, value) {
  try {
    if (value) localStorage.setItem(STORAGE_PREFIX + workspaceId, '1')
    else localStorage.removeItem(STORAGE_PREFIX + workspaceId)
  } catch {
    // Preference is best effort.
  }
}
