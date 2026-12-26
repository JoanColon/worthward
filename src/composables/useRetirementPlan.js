import { computed } from 'vue'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { useStrategyProjection } from '@/composables/useStrategyProjection'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { extractPositionLiabilities } from '@/domain/financial/calculation-context'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'
import { buildRetirementReference } from '@/domain/financial/retirement-reference'

/**
 * Retirement Sustainability of one Your Strategy scenario: the accumulation is projected from that
 * scenario, the Financial Model supplies dividends, rents and debts, and the retirement hypotheses
 * are the transient ones of the same workspace, member and scenario. `enabled` lets a page skip the
 * plan (loading, no data) without building it.
 *
 * `scenario` is a getter returning the accumulation scenario; `translate` is the i18n `t`.
 */
export function useRetirementPlan({ scenario, translate, enabled = () => true }) {
  const { workspaceId, selectedMemberId } = useWorkspaceContext()
  const projection = useStrategyProjection({ scenario, translate })
  const { financialYear, positionMonth, strategyDebts, strategySimulationInput } = projection

  const scopeKey = () => `${workspaceId.value}|${selectedMemberId.value}|${scenario().id}`
  const actions = useRetirementPlanState(scopeKey)

  const liabilities = computed(() => {
    const present = extractPositionLiabilities(
      financialYear.value,
      positionMonth.value,
      selectedMemberId.value,
    )
    const modeled = new Set(strategyDebts.value.map(({ id }) => id))
    return {
      present: present.length > 0,
      allModeled: present.every(({ id }) => modeled.has(id)),
    }
  })

  const reference = computed(() =>
    buildRetirementReference({
      financialYear: financialYear.value,
      month: positionMonth.value,
      memberId: selectedMemberId.value,
      startingBalances: strategySimulationInput.value.startingPosition?.investmentBalances,
    }),
  )

  const plan = computed(() =>
    enabled()
      ? buildRetirementPlan({
          state: actions.state.value,
          asOfDate: financialAsOfDate(workspaceId.value),
          horizonYears: scenario().horizonYears,
          projectionUntil: projection.projectionUntil,
          // The scenario with its Total Returns: the simulation input carries the effective ones.
          // Retirement starts from what Your Strategy models: the same Total Return and gross yield
          // (the income of the financial model, or none with the default total return), and it can
          // edit both.
          scenario: {
            ...strategySimulationInput.value.scenario,
            investmentReturns: Object.fromEntries(
              Object.entries(projection.strategySimulation.value.returns).map(
                ([type, { totalReturnPercent }]) => [type, totalReturnPercent],
              ),
            ),
            investmentYields: Object.fromEntries(
              Object.entries(projection.strategySimulation.value.returns).map(
                ([type, { yieldPercent }]) => [type, yieldPercent],
              ),
            ),
            // And the same tax on that income: the user's, the synced portfolios' or the default.
            dividendTaxPercent: Object.fromEntries(
              Object.entries(projection.strategySimulation.value.returns).map(
                ([type, { taxPercent }]) => [type, taxPercent],
              ),
            ),
          },
          reference: reference.value,
          debtInputs: strategySimulationInput.value.debts || [],
          liabilities: liabilities.value,
        })
      : null,
  )

  return { projection, ...actions, reference, plan }
}
