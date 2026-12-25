import { computed } from 'vue'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { useStrategyProjection } from '@/composables/useStrategyProjection'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { extractPositionLiabilities } from '@/domain/financial/calculation-context'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'

/**
 * Retirement Sustainability of one Your Strategy scenario: the accumulation is projected from that
 * scenario and the retirement hypotheses are the transient ones of the same workspace, member and
 * scenario. `enabled` lets a page skip the plan (loading, no data) without building it.
 *
 * `scenario` is a getter returning the accumulation scenario; `translate` is the i18n `t`.
 */
export function useRetirementPlan({ scenario, translate, enabled = () => true }) {
  const { workspaceId, selectedMemberId } = useWorkspaceContext()
  const projection = useStrategyProjection({ scenario, translate })
  const { financialYear, positionMonth, strategyDebts, strategySimulationInput } = projection

  const scopeKey = () => `${workspaceId.value}|${selectedMemberId.value}|${scenario().id}`
  const { state, update, resetField, resetAll } = useRetirementPlanState(scopeKey)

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

  const plan = computed(() =>
    enabled()
      ? buildRetirementPlan({
          state: state.value,
          asOfDate: financialAsOfDate(workspaceId.value),
          reachedMonth: projection.freedomReachedMonth.value,
          horizonYears: scenario().horizonYears,
          projectionUntil: projection.projectionUntil,
          scenario: strategySimulationInput.value.scenario,
          liabilities: liabilities.value,
        })
      : null,
  )

  // Monte Carlo of the whole cycle: the accumulation up to the retirement month and the withdrawals.
  // A user-set portfolio is fixed in every simulation; a linked one is what each simulation earns.
  const monteCarloInputs = computed(() => {
    const current = plan.value
    const { scenario: simulated, ...input } = strategySimulationInput.value
    const {
      annualCostAtRetirement,
      annualOtherIncomeAtRetirement,
      strategy,
      withdrawalRatePercent,
      inflationAnnualPercent,
      years,
    } = current.result.inputs
    return {
      workspaceId: workspaceId.value,
      memberId: selectedMemberId.value,
      simulation: {
        kind: 'retirement',
        ...input,
        // Only what the simulation reads: the horizon is the retirement month, not the saved one.
        scenario: {
          id: simulated.id,
          allocation: simulated.allocation,
          investmentMix: simulated.investmentMix,
          investmentReturns: simulated.investmentReturns,
          investmentVolatilities: simulated.investmentVolatilities,
          cashAnnualReturnPercent: simulated.cashAnnualReturnPercent,
          inflationAnnualPercent: simulated.inflationAnnualPercent,
          freedDebtPayments: simulated.freedDebtPayments,
        },
        retirement: {
          month: current.month,
          inputs: {
            annualCostAtRetirement,
            annualOtherIncomeAtRetirement,
            strategy,
            withdrawalRatePercent,
            inflationAnnualPercent,
            years,
          },
          balances: current.linked.startingPortfolio ? null : current.composition.balances,
        },
      },
    }
  })

  // Portfolio at the start of each year plus the final one, for the Monte Carlo comparison.
  const deterministicPortfolio = computed(() => {
    const rows = plan.value?.result.years ?? []
    return [
      ...rows.map(({ openingPortfolio }) => openingPortfolio),
      rows.at(-1)?.closingPortfolio ?? 0,
    ]
  })

  return {
    projection,
    state,
    update,
    resetField,
    resetAll,
    plan,
    monteCarloInputs,
    deterministicPortfolio,
  }
}
