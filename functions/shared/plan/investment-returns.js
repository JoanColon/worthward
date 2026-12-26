/**
 * Return contract of an investment type in Your Strategy and Retirement Sustainability.
 *
 * - Total Return (`investmentReturns`, the stored assumption): the return of the type before the tax
 *   on its income. Rates are percent per year.
 * - Default total return: the scenario's own number, with no split. All of it is capital
 *   appreciation (yield 0), so the type pays no income that is taxed during the accumulation.
 * - Financial model return (stock market and fixed income, `returnSources`): the type follows the
 *   income the financial model records for it. That income is NET of tax, so the gross yield is the
 *   income over the value of the type divided by `1 - tax`. The tax is the user's own
 *   (`dividendTaxPercent`) or, without it, the one read from the gross and net dividends of the type's
 *   synced portfolios (also applied to its other linked dividends), or `DEFAULT_DIVIDEND_TAX_PERCENT`
 *   without any. The total return is the capital appreciation (the user's) plus that gross yield. The model
 *   always supplies the Available Share.
 * - Net Yield = Gross Yield x (1 - tax). Return after tax = Capital Appreciation + Net Yield.
 * - Capital Appreciation = Total Return - Gross Yield (it may be negative).
 * - Available Share: the part of the net income the model marks as available (`disposablePercentage`,
 *   weighted by amount). Available income is already counted once, as savings capacity, so it cannot
 *   also grow the position. The rest stays in the position; the tax leaves it.
 * - Effective Portfolio Return = Capital Appreciation + Net Yield x (1 - Available Share).
 *
 * The simulation (deterministic and Monte Carlo) grows each type with its Effective Portfolio
 * Return; the cost basis grows with the new money and with the income that stays (`reinvested`).
 * Simplification: the savings capacity is the current amount of income, constant during the
 * accumulation, while the income taken out of the return grows with the position.
 */
import {
  DEFAULT_DIVIDEND_TAX_PERCENT,
  incomeTaxPercent,
  investmentTypeDefinitions,
  investmentTypePaysIncome,
  returnSourceIsOptIn,
  usesModelReturn,
} from './what-if.js'

/**
 * @param scenario Your Strategy scenario: `investmentReturns` (Total Return), `returnSources` and
 *   `dividendTaxPercent`.
 * @param classIncome by type, what the model says: `{ yieldPercent, availableShare, taxPercent }`;
 *   the first two `null` when there is no income linked to the type, the tax without a synced
 *   portfolio.
 * @returns by type: `{ totalReturnPercent, yieldPercent (gross), netYieldPercent, taxPercent,
 *   linkedTaxPercent, taxSource ('manual' | 'portfolio' | 'default'), yieldSource ('model' |
 *   'none'), modelYieldPercent (net), availableShare, appreciationPercent,
 *   returnAfterTaxPercent, effectivePercent, reinvestedYieldPercent }`.
 */
export function resolveInvestmentReturns({ scenario = {}, classIncome = {} } = {}) {
  return Object.fromEntries(
    investmentTypeDefinitions.map(({ id, returnPercent }) => {
      const totalReturnPercent = Number(scenario.investmentReturns?.[id] ?? returnPercent)
      const model = classIncome[id]?.yieldPercent ?? null
      const followsModel = returnSourceIsOptIn(id) && usesModelReturn(scenario, id)
      const portfolioTax = classIncome[id]?.taxPercent ?? null
      const linkedTaxPercent = portfolioTax ?? DEFAULT_DIVIDEND_TAX_PERCENT
      const taxPercent = incomeTaxPercent(scenario, id, linkedTaxPercent)
      let taxSource = 'default'
      if (scenario.dividendTaxPercent?.[id] != null) taxSource = 'manual'
      else if (portfolioTax != null) taxSource = 'portfolio'
      // The income the model records is net: the gross yield is what pays it before the tax.
      const yieldPercent = followsModel ? (model ?? 0) / (1 - taxPercent / 100) : 0
      const netYieldPercent = yieldPercent * (1 - taxPercent / 100)
      const yieldSource = followsModel ? 'model' : 'none'
      const availableShare = investmentTypePaysIncome(id) ? (classIncome[id]?.availableShare ?? 0) : 0
      const reinvestedYieldPercent = netYieldPercent * (1 - availableShare)
      const appreciationPercent = totalReturnPercent - yieldPercent
      return [
        id,
        {
          totalReturnPercent,
          yieldPercent,
          netYieldPercent,
          taxPercent,
          linkedTaxPercent,
          taxSource,
          yieldSource,
          modelYieldPercent: model,
          availableShare,
          appreciationPercent,
          // What the type grows by once the tax on its income has left it.
          returnAfterTaxPercent: appreciationPercent + netYieldPercent,
          effectivePercent: appreciationPercent + reinvestedYieldPercent,
          reinvestedYieldPercent,
        },
      ]
    }),
  )
}
