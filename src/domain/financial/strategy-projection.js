import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../../functions/shared/positions/annual-projection.js'
import {
  buildStrategyStartingPosition,
  isStrategyRealEstateSubcategory,
  projectFreedomLiabilityReductions,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  calculateSavingsCapacityScenario,
  normalizeStrategyForOptions,
  resolveCashAnnualReturnPercent,
  usesModelReturn,
} from '../../../functions/shared/plan/what-if.js'
import {
  calculateModeledRealEstateReturn,
  calculateScopedCashModelReturn,
  modeledRealEstateForPositions,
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
  realEstateAssets = [],
  asOfDate = null,
  liabilityModels = [],
  resolveCategoryName = () => null,
}) {
  // The Cash return of the financial model, `null` when no account has a return model.
  const cashModelReturnPercent = calculateScopedCashModelReturn({
    financialYear,
    month,
    memberId,
    cashAssets,
  })
  const suggestedCashAnnualReturnPercent = cashModelReturnPercent ?? 0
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
  // Investment properties with a valuation model are worth what the model says, unless the
  // scenario chooses its own return for real estate; the rest of Real estate follows the scenario.
  const modeledInvestmentProperties = modeledRealEstateForPositions({
    financialYear,
    month,
    memberId,
    realEstateAssets,
  }).filter(({ subcategoryId }) => isStrategyRealEstateSubcategory(subcategoryId))
  const modeledRealEstate = usesModelReturn(scenario, 'realEstate')
    ? modeledInvestmentProperties
    : []
  const monthlySavings = Math.max(0, capacity.currentSavingsCapacity)
  // The simulation saves nothing when spending exceeds income, so the shortfall never shows up in
  // its figures: the pages report it next to the projection instead of presenting it as viable.
  const monthlySavingsDeficit = Math.max(0, -capacity.currentSavingsCapacity)

  return {
    suggestedCashAnnualReturnPercent,
    cashModelReturnPercent,
    realEstateModelReturnPercent: calculateModeledRealEstateReturn(modeledInvestmentProperties),
    debts,
    allocation,
    monthlySavings,
    monthlySavingsDeficit,
    input: {
      startingPosition: {
        ...buildStrategyStartingPosition(financialYear, month, memberId),
        modeledRealEstate,
      },
      asOfDate,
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
      debts: debts.map((debt) => strategyDebtInput(debt, asOfDate)),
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
