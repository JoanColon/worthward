import { computed } from 'vue'
import { useDynamicStrategy } from '@/composables/useDynamicStrategy'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { extractPositionLiabilities } from '@/domain/financial/calculation-context'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'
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
  const { financialYear, positionMonth, strategy, projectionUntil } = useDynamicStrategy({
    scenario,
  })

  const scopeKey = () => `${workspaceId.value}|${selectedMemberId.value}|${scenario().id}`
  const actions = useRetirementPlanState(scopeKey)

  const plan = computed(() => {
    if (!enabled()) return null
    const { opening, assumptions, investmentIncome, notices } = strategy.value
    const modeled = new Set(opening.debts.map(({ id }) => id))
    return buildRetirementPlan({
      state: actions.state.value,
      asOfDate: financialAsOfDate(workspaceId.value),
      projectionUntil,
      scenario: strategy.value.scenario,
      assumptions,
      debts: opening.debts,
      hasUnmodeledDebts: extractPositionLiabilities(
        financialYear.value,
        positionMonth.value,
        selectedMemberId.value,
      ).some(({ id }) => !modeled.has(id)),
      reference: buildRetirementReference({
        financialYear: financialYear.value,
        memberId: selectedMemberId.value,
        investmentIncome,
        unlinkedIncome: notices.unlinkedIncome.items,
        unlinkedDebtIds: notices.unlinkedDebtIds,
      }),
    })
  })

  return { ...actions, plan }
}
