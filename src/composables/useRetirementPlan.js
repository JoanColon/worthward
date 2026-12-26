import { computed } from 'vue'
import { useDynamicStrategy } from '@/composables/useDynamicStrategy'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { useRetirementScenarios } from '@/composables/useRetirementScenarios'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'
import { retirementIssues } from '@/domain/financial/simulation-issues'
import { buildRetirementReference } from '@/domain/financial/retirement-reference'

/**
 * Retirement Sustainability of the active Retirement scenario: the accumulation is projected from the
 * Your Strategy scenario it uses, the Financial Model supplies the income that goes on, and the
 * retirement hypotheses are the saved ones of the selected member. Nothing calculated is saved.
 * `enabled` lets a page skip the plan (loading, no data) without building it, and `onSaveError` say
 * that an edit was not saved.
 */
export function useRetirementPlan({ enabled = () => true, onSaveError } = {}) {
  const { workspaceId, selectedMemberId } = useWorkspaceContext()
  const { hypothesis, saveHypothesis, ...scenarios } = useRetirementScenarios({ onSaveError })
  const { strategyScenario } = scenarios
  // Only read with a Your Strategy scenario: without it there is nothing to project.
  const { financialYear, strategy, projectionUntil } = useDynamicStrategy({
    scenario: () => strategyScenario.value,
  })
  const actions = useRetirementPlanState({ source: () => hypothesis.value, save: saveHypothesis })

  const plan = computed(() => {
    if (!enabled()) return null
    if (!strategyScenario.value) {
      return { status: 'unavailable', reason: 'strategyScenarioDeleted' }
    }
    const { opening, assumptions, notices } = strategy.value
    return buildRetirementPlan({
      state: actions.state.value,
      asOfDate: financialAsOfDate(workspaceId.value),
      projectionUntil,
      scenario: strategy.value.scenario,
      assumptions,
      debts: opening.debts,
      reference: buildRetirementReference({
        financialYear: financialYear.value,
        memberId: selectedMemberId.value,
        unlinkedIncome: notices.unlinkedIncome.items,
      }),
    })
  })

  /** What to review before relying on the plan, also when it cannot be calculated. */
  const issues = computed(() =>
    enabled()
      ? retirementIssues({
          strategy: strategyScenario.value ? strategy.value : null,
          plan: plan.value,
        })
      : [],
  )

  return { ...actions, scenarios, plan, issues }
}
