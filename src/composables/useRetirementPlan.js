import { computed } from 'vue'
import { useDynamicStrategy } from '@/composables/useDynamicStrategy'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'
import { retirementIssues } from '@/domain/financial/simulation-issues'
import { buildRetirementReference } from '@/domain/financial/retirement-reference'

/**
 * Retirement Sustainability of one Your Strategy scenario: the accumulation is projected from that
 * scenario, the Financial Model supplies the income that goes on, and the retirement hypotheses are
 * the transient ones of the same workspace, member and scenario. `enabled` lets a page skip the plan
 * (loading, no data) without building it.
 *
 * `scenario` is a getter returning the accumulation scenario.
 */
export function useRetirementPlan({ scenario, enabled = () => true }) {
  const { workspaceId, selectedMemberId } = useWorkspaceContext()
  const { financialYear, strategy, projectionUntil } = useDynamicStrategy({ scenario })

  const scopeKey = () => `${workspaceId.value}|${selectedMemberId.value}|${scenario().id}`
  const actions = useRetirementPlanState(scopeKey)

  const plan = computed(() => {
    if (!enabled()) return null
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
    enabled() ? retirementIssues({ strategy: strategy.value, plan: plan.value }) : [],
  )

  return { ...actions, plan, issues }
}
