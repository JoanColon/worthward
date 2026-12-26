/**
 * One-off redistribution of the investment portfolio when retirement starts. It only transforms the
 * opening position of the retirement engine (value and cost basis of each class): it runs once, before
 * the first year, and nothing is rebalanced afterwards. Cash, property and Business equity take no part.
 *
 * What exceeds its target is sold, and only that. Every sale follows the tax rule of the engine
 * (`investmentSale`), the portfolio itself pays the tax, and what is left buys the classes below their
 * target. The target shares are those of the portfolio after tax, `F`, which is the solution of
 *
 *   F = V - sum(max(0, V_i - w_i * F) * t_i)
 *
 * with `V_i` the value of a class, `w_i` its target share and `t_i` the tax per unit sold.
 */
import {
  RETIREMENT_INVESTMENT_CLASSES,
  investmentSale,
  taxPerGrossSale,
} from './retirement-engine.js'

/** How far from 100 the shares can add up to: only the noise of floating point. */
const TOTAL_TOLERANCE = 1e-6
/** A class this close to its target (half a cent) is already there. */
const VALUE_TOLERANCE = 0.005

const sum = (values) => values.reduce((total, value) => total + value, 0)

/**
 * The target shares of every class (percent), or `null` when they are not a valid allocation: numbers
 * from 0 to 100, only of the financial classes, that add up to 100. An absent class has 0.
 */
export function normalizeRetirementAllocation(allocation) {
  if (allocation == null || typeof allocation !== 'object') return null
  if (Object.keys(allocation).some((type) => !RETIREMENT_INVESTMENT_CLASSES.includes(type))) {
    return null
  }
  const shares = RETIREMENT_INVESTMENT_CLASSES.map((type) => {
    const share = allocation[type] ?? 0
    return share === '' ? NaN : Number(share)
  })
  if (!shares.every((share) => share >= 0 && share <= 100)) return null
  if (Math.abs(sum(shares) - 100) > TOTAL_TOLERANCE) return null
  return Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type, index) => [type, shares[index]]),
  )
}

/** Share of each class (percent) in a portfolio; all 0 without capital. */
export function portfolioShares(values) {
  const total = sum(RETIREMENT_INVESTMENT_CLASSES.map((type) => values[type] || 0))
  return Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [
      type,
      total > 0 ? ((values[type] || 0) / total) * 100 : 0,
    ]),
  )
}

/** The shares with one decimal, to be read and edited: the largest one absorbs the rounding. */
export function roundedShares(shares) {
  const tenths = RETIREMENT_INVESTMENT_CLASSES.map((type) => Math.round((shares[type] || 0) * 10))
  const largest = tenths.indexOf(Math.max(...tenths))
  if (tenths[largest] > 0) tenths[largest] += 1000 - sum(tenths)
  return Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type, index) => [type, tenths[index] / 10]),
  )
}

/**
 * Portfolio left after tax. The right side of the equation is piecewise linear and the set of classes
 * to sell only grows as `F` falls, so solving it for the current set and looking again ends, exactly,
 * in at most one step per class.
 */
function portfolioAfterTax(positions, total) {
  let portfolio = total
  for (let step = 0; step <= positions.length; step += 1) {
    const sold = positions.filter(({ value, weight }) => value > weight * portfolio)
    const divisor = 1 - sum(sold.map(({ weight, taxRate }) => weight * taxRate))
    if (!(divisor > Number.EPSILON)) break
    const next = (total - sum(sold.map(({ value, taxRate }) => value * taxRate))) / divisor
    if (!(next < portfolio)) break
    portfolio = Math.max(0, next)
  }
  return portfolio
}

/**
 * Redistributes the portfolio.
 *
 * - `classes`: `{ value, costBasis }` of each class before it;
 * - `allocation`: target shares in percent (see `normalizeRetirementAllocation`); `null` keeps it as it is;
 * - `capitalGainsTaxPercent`: the flat rate of the retirement.
 *
 * Returns the position of each class after it, with its operations, and the totals. A portfolio that is
 * already at its target, or that is empty, comes back as it was, without operations.
 */
export function redistributeRetirementPortfolio({
  classes = {},
  allocation = null,
  capitalGainsTaxPercent = 0,
}) {
  const shares = allocation == null ? null : normalizeRetirementAllocation(allocation)
  if (allocation != null && !shares) throw new RangeError('A retirement allocation must add up to 100% of the portfolio')
  const taxRate = capitalGainsTaxPercent / 100
  const positions = RETIREMENT_INVESTMENT_CLASSES.map((type) => {
    const value = classes[type]?.value ?? 0
    const costBasis = classes[type]?.costBasis ?? value
    return {
      type,
      value,
      costBasis,
      weight: shares ? shares[type] / 100 : 0,
      taxRate: taxPerGrossSale({ value, costBasis }, taxRate),
    }
  })
  const originalPortfolio = sum(positions.map(({ value }) => value))
  const changed =
    shares != null &&
    originalPortfolio > 0 &&
    positions.some(
      ({ value, weight }) => Math.abs(value - weight * originalPortfolio) > VALUE_TOLERANCE,
    )
  const startingPortfolio = changed ?
    portfolioAfterTax(positions, originalPortfolio) :
    originalPortfolio

  const rows = positions.map((position) => {
    const { type, value, costBasis, weight } = position
    const target = changed ? weight * startingPortfolio : value
    const sale = investmentSale(position, Math.max(0, value - target), taxRate)
    const purchase = Math.max(0, target - value)
    return [
      type,
      {
        value: target,
        // A class that is gone keeps no basis; a purchase enters at what it costs.
        costBasis: target > 0 ? Math.max(0, costBasis - sale.costBasisSold) + purchase : 0,
        sold: sale.sold,
        purchase,
        realizedGain: sale.realizedGain,
        capitalGainsTax: sale.capitalGainsTax,
      },
    ]
  })
  const total = (key) => sum(rows.map(([, row]) => row[key]))
  return {
    changed,
    originalPortfolio,
    startingPortfolio,
    sales: total('sold'),
    purchases: total('purchase'),
    realizedGains: total('realizedGain'),
    capitalGainsTax: total('capitalGainsTax'),
    classes: Object.fromEntries(rows),
  }
}
