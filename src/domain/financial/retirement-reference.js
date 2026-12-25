/**
 * What the Financial Model says about the retirement, read without changing it: dividends and rental
 * income with their links, the portfolios of each investment class, the net dividend yield of each
 * class and the debts whose payment is recorded as an expense. Retirement Sustainability starts its
 * hypotheses from this and never writes it back.
 *
 * Assets are the only source of portfolio values (the Investments module syncs into them), so a
 * portfolio is never counted once as an asset and again as a position of Investments.
 */
import { listRentalIncome } from './dividend-income.js'
import { buildInvestmentIncomeReference } from './investment-income.js'
import { RETIREMENT_INVESTMENT_CLASSES } from '../../../functions/shared/plan/retirement-engine.js'

/** Liability ids an expense item records as its payment (mortgage payments linked to a liability). */
function reconciledLiabilityIds(financialYear) {
  const ids = new Set()
  for (const month of Object.values(financialYear?.months || {})) {
    for (const category of Object.values(month?.expenses?.categories || {})) {
      for (const subcategory of Object.values(category?.subcategories || {})) {
        for (const item of Object.values(subcategory?.items || {})) {
          if (item?.liabilityId) ids.add(item.liabilityId)
        }
      }
    }
  }
  return [...ids]
}

/**
 * @param startingBalances balances by investment class of the accumulation starting position
 *   (`startingPosition.investmentBalances`), the denominator of every class yield.
 */
export function buildRetirementReference({
  financialYear,
  month,
  memberId = 'all',
  startingBalances = {},
}) {
  // The class of each dividend and the yield of each class are the ones Your Strategy uses: see
  // `buildInvestmentIncomeReference`.
  const income = buildInvestmentIncomeReference({
    financialYear,
    month,
    memberId,
    startingBalances,
  })
  const { dividendSources } = income
  const dividendYieldPercent = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [type, income.classes[type].yieldPercent]),
  )
  return {
    dividendSources,
    // Dividends not tied to a portfolio: they remain income, but no sale reduces them.
    unassignedDividends: dividendSources.filter(({ assetClass }) => !assetClass),
    rentalSources: listRentalIncome(financialYear, memberId),
    dividendYieldPercent,
    currentDividends: RETIREMENT_INVESTMENT_CLASSES.reduce(
      (sum, type) => sum + income.classes[type].incomeAnnual,
      0,
    ),
    reconciledLiabilityIds: reconciledLiabilityIds(financialYear),
  }
}
