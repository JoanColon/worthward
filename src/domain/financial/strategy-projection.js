import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../../functions/shared/positions/annual-projection.js'
import {
  buildStrategyStartingPosition,
  isStrategyRealEstateSubcategory,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { resolveInvestmentReturns } from '../../../functions/shared/plan/investment-returns.js'
import { buildInvestmentIncomeReference } from './investment-income.js'
import {
  calculateSavingsCapacityScenario,
  investmentTypePaysIncome,
  normalizeStrategyForOptions,
  netIncomeReturnPercent,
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
  investmentAssets = [],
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
  const startingPosition = buildStrategyStartingPosition(financialYear, month, memberId)
  // The income each type pays is already counted as available income (savings capacity), so the
  // return the simulation grows a type with leaves out the part of the yield that was taken out.
  const incomeReference = buildInvestmentIncomeReference({
    financialYear,
    month,
    memberId,
    startingBalances: startingPosition.investmentBalances,
    modeledProperties: modeledRealEstate,
    investmentAssets,
  })
  const returns = resolveInvestmentReturns({ scenario, classIncome: incomeReference.classes })
  // Types whose return is not split cannot be adjusted, so their available income is reported too.
  const unattributedAvailable = Object.entries(incomeReference.classes).reduce(
    (sum, [type, { availableAnnual }]) =>
      investmentTypePaysIncome(type) ? sum : sum + availableAnnual,
    incomeReference.unattributedAvailable,
  )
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
    // By type: Total Return, yield, appreciation and the effective return the simulation uses.
    returns,
    // What the model says each type pays (yield and available share), independent of the scenario.
    investmentIncome: incomeReference.classes,
    modeledRealEstateYieldPercent: incomeReference.modeledRealEstateYieldPercent,
    // Annual available income that may overlap a return but cannot be tied to a type.
    unattributedAvailableIncome: unattributedAvailable,
    input: {
      startingPosition: { ...startingPosition, modeledRealEstate },
      asOfDate,
      scenario: {
        ...scenario,
        // The simulation grows each type with its effective return; the Total Return stays in `returns`.
        investmentReturns: Object.fromEntries(
          Object.entries(returns).map(([type, { effectivePercent }]) => [type, effectivePercent]),
        ),
        investmentReinvestedYields: Object.fromEntries(
          Object.entries(returns).map(([type, { reinvestedYieldPercent }]) => [
            type,
            reinvestedYieldPercent,
          ]),
        ),
        allocation,
        // Cash grows with its return after the tax on its interest.
        cashAnnualReturnPercent: netIncomeReturnPercent(
          resolveCashAnnualReturnPercent(scenario, suggestedCashAnnualReturnPercent),
          scenario.cashTaxPercent,
        ),
      },
      simulatedMonthlySavings: monthlySavings,
      simulatedSavingsCapacity: capacity.currentSavingsCapacity,
      simulatedMonthlyCost: capacity.monthlyCostOfLife,
      debts: debts.map((debt) => strategyDebtInput(debt, asOfDate)),
    },
  }
}
