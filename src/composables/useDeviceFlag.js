import { ref, watch } from 'vue'

/**
 * Remembers an on/off display preference on this device, per `id` (a workspace or a user).
 * Storage failures (private mode, quota) fall back to in-memory state.
 */
export function useDeviceFlag(prefix, id) {
  const flag = ref(read(prefix + id()))
  watch(id, (value) => {
    flag.value = read(prefix + value)
  })
  watch(flag, (value) => write(prefix + id(), value))
  return flag
}

function read(key) {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function write(key, value) {
  try {
    if (value) localStorage.setItem(key, '1')
    else localStorage.removeItem(key)
  } catch {
    // Preference is best effort.
  }
}
