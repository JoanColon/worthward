import { computed } from 'vue'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import {
  MAX_RETIREMENT_SCENARIOS,
  accumulationScenario,
  activeRetirementScenario,
} from '@/domain/financial/retirement-scenarios'
import { DEFAULT_RETIREMENT_STATE } from '@/domain/financial/retirement-plan'
import { useRetirementScenariosStore } from '@/stores/retirement-scenarios-store'
import { useWhatIfStore } from '@/stores/what-if-store'

/**
 * The saved Retirement scenarios of the current workspace and the hypotheses of the active one for the
 * selected member. As in Your Strategy, every change is saved in the active scenario. Actions resolve to
 * whether it was saved; `onSaveError` lets a page say that it was not.
 */
export function useRetirementScenarios({ onSaveError = () => {} } = {}) {
  const store = useRetirementScenariosStore()
  const whatIfStore = useWhatIfStore()
  const { workspaceId, selectedMemberId } = useWorkspaceContext()

  const scenarios = computed(() => store.config.scenarios)
  const activeScenario = computed(() => activeRetirementScenario(store.config))
  /** `null` when it was deleted in Your Strategy. */
  const strategyScenario = computed(() =>
    accumulationScenario(activeScenario.value, whatIfStore.config),
  )
  const hypothesis = computed(
    () => activeScenario.value.hypotheses[selectedMemberId.value] || DEFAULT_RETIREMENT_STATE,
  )

  async function save(changes) {
    const next = { ...store.config, ...changes }
    try {
      await store.save(workspaceId.value, {
        ...next,
        // The first save fixes the accumulation the built-in scenario was showing.
        scenarios: next.scenarios.map((scenario) => ({
          ...scenario,
          strategyScenarioId: scenario.strategyScenarioId ?? whatIfStore.config.activeScenarioId,
        })),
      })
      return true
    } catch (error) {
      onSaveError(error)
      return false
    }
  }

  const updateActive = (changes) =>
    save({
      scenarios: scenarios.value.map((scenario) =>
        scenario.id === activeScenario.value.id ? { ...scenario, ...changes } : scenario,
      ),
    })

  /** Adds a scenario and makes it the active one. */
  async function append(scenario) {
    if (scenarios.value.length >= MAX_RETIREMENT_SCENARIOS) return false
    const id = `retirement-${Date.now()}`
    return save({ scenarios: [...scenarios.value, { ...scenario, id }], activeScenarioId: id })
  }

  return {
    scenarios,
    activeScenario,
    strategyScenario,
    hypothesis,
    select: (id) => save({ activeScenarioId: id }),
    /** A scenario with every hypothesis linked, on the accumulation being shown. */
    add: (name) =>
      append({
        name,
        strategyScenarioId: strategyScenario.value?.id ?? whatIfStore.config.activeScenarioId,
        hypotheses: {},
      }),
    duplicate: (name) => append({ ...activeScenario.value, name }),
    rename: (name) => updateActive({ name }),
    async remove() {
      if (scenarios.value.length === 1) return false
      const rest = scenarios.value.filter(({ id }) => id !== activeScenario.value.id)
      return save({ scenarios: rest, activeScenarioId: rest[0].id })
    },
    selectStrategyScenario: (id) => updateActive({ strategyScenarioId: id }),
    saveHypothesis: (state) =>
      updateActive({
        hypotheses: { ...activeScenario.value.hypotheses, [selectedMemberId.value]: state },
      }),
  }
}
