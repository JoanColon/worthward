import { defineStore } from 'pinia'
import {
  defaultRetirementScenariosConfig,
  normalizeRetirementScenariosConfig,
} from '@/domain/financial/retirement-scenarios'
import {
  getRetirementScenarios,
  saveRetirementScenarios,
} from '@/services/firebase/retirement-scenarios.service'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { useWorkspaceConfig } from '@/stores/workspace-config'

/** The saved Retirement scenarios of a workspace, independent of those of Your Strategy. */
export const useRetirementScenariosStore = defineStore('retirement-scenarios', () => {
  const { config, loading, saving, loadError, saveError, loadedWorkspaceId, ...state } =
    useWorkspaceConfig({
      name: 'Retirement scenarios',
      defaults: defaultRetirementScenariosConfig,
      normalize: normalizeRetirementScenariosConfig,
      isMemoryOnly: isDemoWorkspaceId,
    })

  async function load(workspaceId, force = false) {
    if (!workspaceId || (!force && loadedWorkspaceId.value === workspaceId)) return config.value
    return state.load(workspaceId, () => getRetirementScenarios(workspaceId))
  }

  function save(workspaceId, changes) {
    return state.save(workspaceId, changes, saveRetirementScenarios)
  }

  return { config, loading, saving, error: loadError, saveError, load, save, reset: state.reset }
})
