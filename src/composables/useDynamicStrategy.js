import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { liabilityCategoryName } from '@/config/liability-categories'
import { financialMonthForWorkspace } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { calculateStrategyDebtPayoff, regularPayoffMonths } from '@/domain/financial/debt-payoff'
import { buildDynamicStrategy } from '@/domain/financial/strategy-opening'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { currentFinancialMonth } from '../../functions/shared/positions/annual-projection.js'
import { findFreedomMonth, projectStrategy } from '../../functions/shared/plan/strategy-engine.js'
import { findLatestObservedPositionMonth } from '../../functions/shared/plan/strategy-simulation.js'

// Pages evaluate the projection while the model is still loading: it starts from nothing until then.
const EMPTY_FINANCIAL_YEAR = Object.freeze({ months: {} })

/**
 * The dynamic projection of one Your Strategy scenario, from the Financial Model of the current
 * workspace and member scope. Your Strategy, Plan, Home and Retirement read it from here, so they show
 * the same figures. `scenario` is a getter returning the scenario; nothing here changes it or the
 * active one, and nothing is calculated until it is read.
 */
export function useDynamicStrategy({ scenario }) {
  const { t } = useI18n()
  const model = useFinancialModel()
  const assetsStore = useAssetsStore()
  const liabilitiesStore = useLiabilitiesStore()
  const { workspaceId, selectedMemberId } = useWorkspaceContext()

  const financialYear = computed(() => model.plan.value || EMPTY_FINANCIAL_YEAR)
  const positionMonth = computed(() =>
    findLatestObservedPositionMonth(
      financialYear.value,
      financialMonthForWorkspace(workspaceId.value, currentFinancialMonth()),
    ),
  )
  /** The opening state and assumptions of any scenario, for example one that is being edited. */
  const strategyFor = (value) =>
    buildDynamicStrategy({
      financialYear: financialYear.value,
      month: positionMonth.value,
      memberId: selectedMemberId.value,
      scenario: value,
      cashAssets: assetsStore.itemsForCategory('cash'),
      realEstateAssets: assetsStore.itemsForCategory('real_estate'),
      investmentAssets: assetsStore.itemsForCategory('investment'),
      asOfDate: financialAsOfDate(workspaceId.value),
      liabilityModels: liabilitiesStore.allItems,
      resolveCategoryName: (categoryId) => liabilityCategoryName(categoryId, t),
    })
  const strategy = computed(() => strategyFor(scenario()))
  const projection = computed(() => projectStrategy(strategy.value))
  /** The same flows without a strategy: the savings are not allocated. */
  const baseline = computed(() => projectStrategy(strategy.value, { allocateSavings: false }))

  /**
   * The projection up to `months`: the one of the scenario when it reaches that far, otherwise a
   * longer one run only for this request.
   */
  function projectionUntil(months) {
    if (scenario().horizonYears * 12 >= months) return projection.value
    return projectStrategy(strategyFor({ ...scenario(), horizonYears: Math.ceil(months / 12) }))
  }

  /** How every debt is repaid, also after the horizon of the scenario. */
  const debtPayoff = computed(() => {
    const { debts } = strategy.value
    const asOfDate = financialAsOfDate(workspaceId.value)
    return calculateStrategyDebtPayoff({
      debts,
      projection: projectionUntil(regularPayoffMonths(debts, asOfDate)),
      asOfDate,
    })
  })

  // Milestones start from the current Financial Model, not from recorded history.
  const currentMilestones = computed(() =>
    calculateMilestoneProgress({
      financialYear: financialYear.value,
      month: positionMonth.value,
      memberId: selectedMemberId.value,
    }),
  )
  /** The next Freedom milestone, or the last one when all are reached. */
  const freedomMilestone = computed(() => {
    const relevant = currentMilestones.value.filter(
      ({ family, relevant: applies }) => family === 'freedom' && applies,
    )
    return relevant.find(({ reached }) => !reached) || relevant.at(-1) || null
  })
  const freedomReachedMonth = computed(() =>
    findFreedomMonth(projection.value.monthlyPoints, freedomMilestone.value?.target),
  )

  return {
    financialYear,
    positionMonth,
    strategy,
    strategyFor,
    projection,
    projectionUntil,
    baseline,
    debtPayoff,
    currentMilestones,
    freedomMilestone,
    freedomReachedMonth,
  }
}
