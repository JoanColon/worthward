/**
 * Return contract of an investment type in Your Strategy and Retirement Sustainability.
 *
 * - Total Return (`investmentReturns`, the stored assumption): capital appreciation plus the income
 *   the investment pays (dividends, interest, rent). Rates are percent per year.
 * - Investment Income Yield: that income over the value of the type. It comes from the financial
 *   scenario's own hypothesis: `investmentYields` or, without it, `defaultInvestmentYields` (1.5
 *   stock market, 2.5 fixed income, zero for the rest; crypto, business equity and other are not
 *   split). The income the financial model records is not the yield, unless the scenario chooses the
 *   financial model return for the type (`returnSources`: stock market and fixed income): then the
 *   yield is the income the model records over the value of the type, and it is not editable. The
 *   model always supplies the Available Share.
 * - Capital Appreciation = Total Return - Investment Income Yield (it may be negative).
 * - Available Share: the part of that income the model marks as available (`disposablePercentage`,
 *   weighted by amount). Available income is already counted once, as savings capacity, so it cannot
 *   also grow the position. The rest stays in the position through the return.
 * - Effective Portfolio Return = Capital Appreciation + Yield x (1 - Available Share)
 *                              = Total Return - Yield x Available Share.
 *
 * The simulation (deterministic and Monte Carlo) grows each type with its Effective Portfolio
 * Return; the cost basis grows with the new money and with the income that stays (`reinvested`).
 * Simplification: the savings capacity is the current amount of income, constant during the
 * accumulation, while the income taken out of the return grows with the position.
 */
import {
  defaultInvestmentYields,
  investmentTypeDefinitions,
  investmentTypePaysIncome,
  returnSourceIsOptIn,
  usesModelReturn,
} from './what-if.js'

/**
 * @param scenario Your Strategy scenario: `investmentReturns` (Total Return) and the optional
 *   manual `investmentYields`.
 * @param classIncome by type, what the model says: `{ yieldPercent, availableShare }`; each `null`
 *   when there is no income linked to the type.
 * @returns by type: `{ totalReturnPercent, yieldPercent, yieldSource ('model' | 'manual' | 'default' | 'none'),
 *   modelYieldPercent, availableShare, appreciationPercent, effectivePercent, reinvestedYieldPercent }`.
 */
export function resolveInvestmentReturns({ scenario = {}, classIncome = {} } = {}) {
  return Object.fromEntries(
    investmentTypeDefinitions.map(({ id, returnPercent }) => {
      const totalReturnPercent = Number(scenario.investmentReturns?.[id] ?? returnPercent)
      const manual = scenario.investmentYields?.[id]
      const model = classIncome[id]?.yieldPercent ?? null
      const paysIncome = investmentTypePaysIncome(id)
      const followsModel = returnSourceIsOptIn(id) && usesModelReturn(scenario, id)
      const hasManual = !followsModel && paysIncome && manual != null && Number.isFinite(Number(manual))
      let yieldPercent = hasManual ? Number(manual) : defaultInvestmentYields[id]
      if (followsModel) yieldPercent = model ?? 0
      let yieldSource = 'none'
      if (followsModel) yieldSource = 'model'
      else if (hasManual) yieldSource = 'manual'
      else if (yieldPercent > 0) yieldSource = 'default'
      const availableShare = paysIncome ? (classIncome[id]?.availableShare ?? 0) : 0
      return [
        id,
        {
          totalReturnPercent,
          yieldPercent,
          yieldSource,
          modelYieldPercent: model,
          availableShare,
          appreciationPercent: totalReturnPercent - yieldPercent,
          effectivePercent: totalReturnPercent - yieldPercent * availableShare,
          reinvestedYieldPercent: yieldPercent * (1 - availableShare),
        },
      ]
    }),
  )
}
