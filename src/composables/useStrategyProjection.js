import { computed } from 'vue'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { financialMonthForWorkspace } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { buildStrategySimulation } from '@/domain/financial/strategy-projection'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { liabilityCategoryName } from '@/config/liability-categories'
import {
  currentFinancialMonth,
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  findCoverageTargetMonth,
  findLatestObservedPositionMonth,
  simulateAllocationStrategy,
} from '../../functions/shared/plan/strategy-simulation.js'
import { calculateSavingsCapacityScenario } from '../../functions/shared/plan/what-if.js'

/**
 * Deterministic projection of one Your Strategy scenario, derived from the Financial Model of the
 * current workspace and member scope. It reads the scenario it is given and never the page state of
 * Your Strategy, so any page can project any scenario without changing the active one.
 *
 * `scenario` is a getter or ref-like function returning the scenario to project.
 */
export function useStrategyProjection({ scenario, translate }) {
  const model = useFinancialModel()
  const assetsStore = useAssetsStore()
  const liabilitiesStore = useLiabilitiesStore()
  const whatIfStore = useWhatIfStore()
  const { workspaceId, selectedMemberId } = useWorkspaceContext()

  const financialYear = computed(() => model.plan.value)
  const positionMonth = computed(() =>
    findLatestObservedPositionMonth(
      financialYear.value,
      financialMonthForWorkspace(workspaceId.value, currentFinancialMonth()),
    ),
  )
  const strategySimulation = computed(() =>
    buildStrategySimulation({
      financialYear: financialYear.value,
      month: positionMonth.value,
      memberId: selectedMemberId.value,
      scenario: scenario(),
      cashAssets: assetsStore.itemsForCategory('cash'),
      realEstateAssets: assetsStore.itemsForCategory('real_estate'),
      investmentAssets: assetsStore.itemsForCategory('investment'),
      asOfDate: financialAsOfDate(workspaceId.value),
      liabilityModels: liabilitiesStore.allItems,
      resolveCategoryName: (categoryId) => liabilityCategoryName(categoryId, translate),
    }),
  )
  // Shared by the deterministic projection and Monte Carlo, so both run from the same inputs.
  const strategySimulationInput = computed(() => strategySimulation.value.input)
  const strategyDebts = computed(() => strategySimulation.value.debts)
  const projection = computed(() => simulateAllocationStrategy(strategySimulationInput.value))
  const simulation = computed(() =>
    calculateSavingsCapacityScenario({
      availableIncome: financialYearAvailableIncomeValue(
        financialYear.value,
        selectedMemberId.value,
      ),
      costOfLife: financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value),
      discretionary: financialYearExpenseNecessityValue(
        financialYear.value,
        'lifestyle',
        selectedMemberId.value,
      ),
      reductionPercent: whatIfStore.config.discretionaryReductionPercent,
    }),
  )

  // Freedom starts from the current Financial Model: `financialYear` is the in-memory model plan,
  // which carries the current classification and mortgage links. Recorded history is never read.
  const currentMilestones = computed(() =>
    calculateMilestoneProgress({
      financialYear: financialYear.value,
      month: positionMonth.value,
      memberId: selectedMemberId.value,
    }),
  )
  const freedomMilestone = computed(() => {
    const relevant = currentMilestones.value.filter(
      ({ family, relevant: applies }) => family === 'freedom' && applies,
    )
    return relevant.find(({ reached }) => !reached) || relevant.at(-1) || null
  })
  // Cost of Life and target of the Freedom milestone, shared by the deterministic Freedom outcome and
  // Monte Carlo. Both read the same gross Available Wealth of every projected month.
  const freedomContext = computed(() => {
    if (!freedomMilestone.value) return null
    return {
      currentPeriodCost: simulation.value.monthlyCostOfLife * 12,
      target: freedomMilestone.value.target,
    }
  })
  // Month in which the projection reaches the Freedom target.
  const freedomReachedMonth = computed(() => {
    if (!freedomMilestone.value || !freedomContext.value) return null
    return findCoverageTargetMonth({
      monthlyPoints: projection.value.strategy.monthlyPoints,
      currentPeriodCost: freedomContext.value.currentPeriodCost,
      annualInflationPercent: scenario().inflationAnnualPercent,
      target: freedomMilestone.value.target,
      periodCosts: projection.value.monthlyCosts.map((cost) => cost * 12),
    })
  })

  /**
   * The projection up to `months`: the one of the scenario when it reaches that far, otherwise a
   * longer one run only for this request. The saved scenario never changes.
   */
  function projectionUntil(months) {
    const current = projection.value
    if (current.strategy.monthlyPoints.length > months) {
      return { monthlyPoints: current.strategy.monthlyPoints, debtPlan: current.debtPlan }
    }
    const longer = simulateAllocationStrategy({
      ...strategySimulationInput.value,
      scenario: {
        ...strategySimulationInput.value.scenario,
        horizonYears: Math.ceil((months + 1) / 12),
      },
    })
    return { monthlyPoints: longer.strategy.monthlyPoints, debtPlan: longer.debtPlan }
  }

  return {
    financialYear,
    positionMonth,
    strategySimulation,
    strategySimulationInput,
    strategyDebts,
    projection,
    simulation,
    currentMilestones,
    freedomMilestone,
    freedomContext,
    freedomReachedMonth,
    projectionUntil,
  }
}
