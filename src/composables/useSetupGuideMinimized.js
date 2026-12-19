import { useDeviceFlag } from '@/composables/useDeviceFlag'

/** Remembers on this device whether the informational setup guide is minimized for a workspace. */
export function useSetupGuideMinimized(workspaceId) {
  return useDeviceFlag('worthward:setup-guide-minimized:', workspaceId)
}
