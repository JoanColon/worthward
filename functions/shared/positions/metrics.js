/**
 * Small deterministic metrics derived from financial positions, including net worth, savings capacity, safety coverage, and funded years.
 */
import { roundMoneyOrZero } from '../core/money.js'

/** Calculates net worth as total assets minus total liabilities at the same valuation date. */
export function calculateNetWorth(totalAssets, totalLiabilities) {
  return roundMoneyOrZero((Number(totalAssets) || 0) - (Number(totalLiabilities) || 0))
}

/**
 * Calculates savings capacity as disposable income minus cost of life for the same period.
 * The result is intentionally not rounded: each consumer retains its existing precision policy.
 */
export function calculateSavingsCapacity(disposableIncome, costOfLife) {
  return (Number(disposableIncome) || 0) - (Number(costOfLife) || 0)
}

/**
 * Calculates the whole-percentage share of disposable income retained as savings capacity.
 * Returns null when income is not positive: the ratio is undefined, which is not the same as 0 %.
 */
export function calculateSavingsRatePercent(savingsCapacity, disposableIncome) {
  const income = Number(disposableIncome) || 0
  return income > 0 ? Math.round(((Number(savingsCapacity) || 0) / income) * 100) : null
}

/**
 * Calculates the whole-percentage share of disposable income consumed by cost of life.
 * Returns null when income is not positive (undefined ratio, not 0 %).
 */
export function calculateCostOfLifeRatioPercent(costOfLife, disposableIncome) {
  const income = Number(disposableIncome) || 0
  return income > 0 ? Math.round(((Number(costOfLife) || 0) / income) * 100) : null
}

/**
 * Calculates how many months of annual cost of life can be funded by a cash balance.
 * Returns null without a positive cost of life: coverage of nothing is undefined, not 0 months.
 */
export function calculateSafetyCoverageMonths(cash, annualExpenses) {
  const cost = Number(annualExpenses) || 0
  return cost > 0 ? (Number(cash) || 0) / (cost / 12) : null
}

/**
 * Calculates how many years of annual cost of life can be funded by Available Wealth (gross, see
 * `positions/available-wealth.js`).
 * Returns null without a positive cost of life (undefined, not 0 years).
 */
export function calculateFundedYears(availableWealth, annualExpenses) {
  const cost = Number(annualExpenses) || 0
  return cost > 0 ? Math.max(0, (Number(availableWealth) || 0) / cost) : null
}
