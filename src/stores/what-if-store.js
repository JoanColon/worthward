import { ref } from 'vue'
import { defineStore } from 'pinia'
import { defaultWhatIfConfig, normalizeWhatIfConfig } from '../../functions/shared/plan/what-if.js'
import {
  getWhatIfConfig,
  saveWhatIfSimulation as saveWhatIfSimulationDocument,
  saveWhatIfStrategy as saveWhatIfStrategyDocument,
} from '@/services/firebase/what-if.service'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { useWorkspaceConfig } from '@/stores/workspace-config'

export const useWhatIfStore = defineStore('what-if', () => {
  const state = useWorkspaceConfig({
    name: 'What If',
    defaults: defaultWhatIfConfig,
    normalize: normalizeWhatIfConfig,
    isMemoryOnly: isDemoWorkspaceId,
  })
  const strategyLoadedWorkspaceId = ref(null)

  async function load(workspaceId, force = false, { includeStrategy = true } = {}) {
    const hasRequestedConfig =
      state.loadedWorkspaceId.value === workspaceId &&
      (!includeStrategy || strategyLoadedWorkspaceId.value === workspaceId)
    if (!workspaceId || (!force && hasRequestedConfig)) return state.config.value
    const loaded = await state.load(workspaceId, () =>
      getWhatIfConfig(workspaceId, { includeStrategy }),
    )
    if (loaded) strategyLoadedWorkspaceId.value = includeStrategy ? workspaceId : null
    return loaded
  }

  function saveSimulation(workspaceId, changes) {
    return state.save(workspaceId, changes, saveWhatIfSimulationDocument)
  }

  function saveStrategy(workspaceId, changes) {
    return state.save(workspaceId, changes, saveWhatIfStrategyDocument)
  }

  function reset() {
    state.reset()
    strategyLoadedWorkspaceId.value = null
  }

  return {
    config: state.config,
    loading: state.loading,
    saving: state.saving,
    error: state.loadError,
    saveError: state.saveError,
    load,
    saveSimulation,
    saveStrategy,
    reset,
  }
})
