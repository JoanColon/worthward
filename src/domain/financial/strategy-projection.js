import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../../functions/shared/positions/annual-projection.js'
import {
  buildStrategyStartingPosition,
  projectFreedomLiabilityReductions,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  calculateSavingsCapacityScenario,
  normalizeStrategyForOptions,
  resolveCashAnnualReturnPercent,
} from '../../../functions/shared/plan/what-if.js'
import {
  calculateScopedCashAnnualReturn,
  extractPositionLiabilities,
  strategyDebtInput,
  strategyDebtsForPositions,
  strategyEligibleDebts,
} from './calculation-context.js'
import { investableWealthAt, primaryHomeMortgageLiabilityIds } from './investable-wealth.js'

/**
 * Resolves everything a Your Strategy scenario is simulated from. Your Strategy, Plan and Home all
 * pass `input` to `simulateAllocationStrategy`, so the three show the same projection: none of them
 * assembles savings, debt, allocation or returns on its own.
 */
export function buildStrategySimulation({
  financialYear,
  month,
  memberId = 'all',
  scenario,
  cashAssets = [],
  liabilityModels = [],
  resolveCategoryName = () => null,
}) {
  const suggestedCashAnnualReturnPercent = calculateScopedCashAnnualReturn({
    financialYear,
    month,
    memberId,
    cashAssets,
  })
  const capacity = calculateSavingsCapacityScenario({
    availableIncome: financialYearAvailableIncomeValue(financialYear, memberId),
    costOfLife: financialYearFlowValue(financialYear, 'expenses', memberId),
    discretionary: financialYearExpenseNecessityValue(financialYear, 'lifestyle', memberId),
  })
  const debts = strategyEligibleDebts(
    strategyDebtsForPositions(
      extractPositionLiabilities(financialYear, month, memberId, resolveCategoryName),
      liabilityModels,
      memberId,
    ),
  )
  const allocation = normalizeStrategyForOptions(scenario.allocation, {
    cash: true,
    debt: debts.length > 0,
  })
  const monthlySavings = Math.max(0, capacity.currentSavingsCapacity)

  return {
    suggestedCashAnnualReturnPercent,
    debts,
    allocation,
    monthlySavings,
    input: {
      startingPosition: buildStrategyStartingPosition(financialYear, month, memberId),
      scenario: {
        ...scenario,
        allocation,
        cashAnnualReturnPercent: resolveCashAnnualReturnPercent(
          scenario,
          suggestedCashAnnualReturnPercent,
        ),
      },
      simulatedMonthlySavings: monthlySavings,
      simulatedSavingsCapacity: capacity.currentSavingsCapacity,
      simulatedMonthlyCost: capacity.monthlyCostOfLife,
      debts: debts.map(strategyDebtInput),
    },
  }
}

/**
 * Context of the projected Freedom of a scenario, shared by Your Strategy, Plan and Monte Carlo.
 * The starting wealth is the exact current net investable wealth (a deficit is kept), and the
 * debts Freedom counts are repaid alongside the assets following the scenario's `debtPlan`: the
 * primary-home mortgage is not one of them, so repaying it improves net worth but never Freedom.
 * `unmodeledLiabilities` lists the counted liabilities that stay at their current balance because
 * the plan cannot amortize them (credit cards are not reported: a strategy never repays them).
 */
export function buildFreedomProjectionContext({
  financialYear,
  month,
  memberId = 'all',
  debtPlan = null,
  horizonMonths = 0,
}) {
  const excludedIds = primaryHomeMortgageLiabilityIds(financialYear?.months?.[month])
  const planned = new Set(debtPlan?.order || [])
  return {
    currentNetInvestableWealth: investableWealthAt(financialYear, month, { memberId }),
    liabilityReductions: projectFreedomLiabilityReductions({
      debtPlan,
      include: (id) => !excludedIds.has(id),
      months: horizonMonths,
    }),
    unmodeledLiabilities: extractPositionLiabilities(financialYear, month, memberId)
      .filter(
        ({ id, categoryId }) =>
          !excludedIds.has(id) && !planned.has(id) && categoryId !== 'credit_card_debt',
      )
      .map(({ id, balance }) => ({ id, balance })),
  }
}
