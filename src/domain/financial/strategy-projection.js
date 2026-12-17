import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { buildStrategyStartingPosition } from '../../../functions/shared/plan/strategy-simulation.js'
import {
  calculateSavingsCapacityScenario,
  normalizeStrategyForOptions,
  resolveCashAnnualReturnPercent,
} from '../../../functions/shared/plan/what-if.js'
import {
  calculateScopedCashAnnualReturn,
  extractPositionLiabilities,
  selectStrategyDebt,
  strategyDebtInput,
  strategyDebtsForPositions,
} from './calculation-context.js'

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
  asOfDate,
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
  const debts = strategyDebtsForPositions(
    extractPositionLiabilities(financialYear, month, memberId, resolveCategoryName),
    liabilityModels,
    memberId,
  )
  const debt = selectStrategyDebt(debts, scenario.selectedLiabilityId)
  const allocation = normalizeStrategyForOptions(scenario.allocation, {
    cash: true,
    debt: Boolean(debt),
  })
  const monthlySavings = Math.max(0, capacity.currentSavingsCapacity)

  return {
    suggestedCashAnnualReturnPercent,
    debts,
    debt,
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
      simulatedMonthlyCost: capacity.monthlyCostOfLife,
      debtAvailable: Boolean(debt),
      debt: strategyDebtInput(debt),
      asOfDate,
    },
  }
}
