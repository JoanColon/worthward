/**
 * Adapter between the accumulation projection of Your Strategy and the retirement engine
 * (`retirement-withdrawals.js`): which month of the projection a retirement year is, what the
 * portfolio and the Cost of Life are at that month, and the growth factors of the retirement.
 *
 * Convention: the retirement year is a calendar year and retirement starts on 1 January of it. The
 * monthly projection advances in calendar months from the valuation date (`asOfDate`), so a retirement
 * year maps to the projection point of the January of that year. The current year means "retire from
 * today" (month 0, the valuation date). A year before the current one is not valid.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import {
  deterministicInvestmentGrowthFactor,
  sumFreedomInvestableBalances,
} from './strategy-simulation.js'
import { compoundReturnFactorForMonths } from '../core/rates.js'
import { RETIREMENT_ASSET_CLASSES } from './retirement-withdrawals.js'

/** The longest accumulation the projection can run (see `normalizeStrategyScenario`). */
export const MAX_RETIREMENT_START_MONTHS = 50 * 12

const FREEDOM_CLASSES = RETIREMENT_ASSET_CLASSES.filter((type) => type !== 'cash')

function parseAsOfDate(asOfDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(asOfDate || ''))
  if (!match) throw new RangeError('A valid valuation date (YYYY-MM-DD) is required')
  return { year: Number(match[1]), month: Number(match[2]) }
}

/**
 * Month of the projection at which a retirement year starts, or why it cannot be calculated.
 * `month` is counted from `asOfDate` (0 is the valuation date); `calendarYear` is its calendar year.
 */
export function retirementMonthForYear({
  asOfDate,
  retirementYear,
  maxMonths = MAX_RETIREMENT_START_MONTHS,
} = {}) {
  const asOf = parseAsOfDate(asOfDate)
  const year = retirementYear == null || retirementYear === '' ? NaN : Number(retirementYear)
  if (!Number.isInteger(year)) return { valid: false, reason: 'invalid', month: null }
  if (year < asOf.year) return { valid: false, reason: 'past', month: null }
  // Months from the valuation month to January of the retirement year.
  const month = year === asOf.year ? 0 : (year - asOf.year) * 12 + (1 - asOf.month)
  if (month > maxMonths) return { valid: false, reason: 'beyondProjection', month: null }
  return { valid: true, reason: null, month, calendarYear: year }
}

/** Calendar year of a projection month. */
export function calendarYearAtProjectionMonth(asOfDate, month) {
  const asOf = parseAsOfDate(asOfDate)
  return asOf.year + Math.floor((asOf.month - 1 + Math.max(0, Math.round(month))) / 12)
}

/**
 * Default retirement year, with where it comes from:
 * - `today`: the Freedom target is already met (milestone month 0);
 * - `milestone`: the first year whose January does not come before the month the milestone is
 *   reached, so retirement is never declared before the goal is met;
 * - `horizon`: no milestone date inside the projection, so the year at the end of the horizon; it
 *   does not claim any achievement date.
 */
export function defaultRetirementYear({ asOfDate, reachedMonth = null, horizonYears = 20 } = {}) {
  const asOf = parseAsOfDate(asOfDate)
  if (reachedMonth === 0) return { year: asOf.year, source: 'today' }
  if (Number.isInteger(reachedMonth) && reachedMonth > 0) {
    let year = calendarYearAtProjectionMonth(asOfDate, reachedMonth)
    const { month } = retirementMonthForYear({ asOfDate, retirementYear: year, maxMonths: Infinity })
    if (month < reachedMonth) year += 1
    return { year, source: 'milestone' }
  }
  return { year: asOf.year + Math.max(1, Math.round(horizonYears)), source: 'horizon' }
}

/**
 * The retirement starting point from a point of the accumulation projection: the balances of Cash
 * and of the investments Available Wealth counts (Business equity is not one), and the Cost of Life
 * the projection shows for that month (nominal, inflation applied once, with the Debt payments
 * behavior of Settings). The total is exactly the Available Wealth Freedom reads at that month.
 */
export function buildRetirementStart(point) {
  if (!point) throw new RangeError('A projection point is required')
  const balances = {
    cash: point.cash || 0,
    ...Object.fromEntries(FREEDOM_CLASSES.map((type) => [type, point.investmentBalances?.[type] || 0])),
  }
  return {
    month: point.month,
    balances,
    startingPortfolio: money(point.cash + sumFreedomInvestableBalances(point.investmentBalances || {})),
    annualCost: point.inflationAdjustedAnnualCost,
    inflationFactor: point.inflationFactor,
  }
}

/**
 * Spreads a manual starting portfolio over the reference composition, keeping its proportions. Without
 * a usable reference composition the scenario's investment mix is used (stock market when it has
 * none), and `source` says so: it never averages returns or volatilities.
 */
export function scaleRetirementBalances({ reference = {}, total = 0, investmentMix = {} } = {}) {
  const target = Math.max(0, Number(total) || 0)
  const referenceTotal = RETIREMENT_ASSET_CLASSES.reduce((sum, type) => sum + (reference[type] || 0), 0)
  if (referenceTotal > 0) {
    return {
      source: 'reference',
      balances: Object.fromEntries(
        RETIREMENT_ASSET_CLASSES.map((type) => [type, ((reference[type] || 0) / referenceTotal) * target]),
      ),
    }
  }
  const weights = Object.entries(investmentMix || {})
    .filter(([type, value]) => FREEDOM_CLASSES.includes(type) && Number(value?.allocation) > 0)
    .map(([type, value]) => [type, Number(value.allocation)])
  const entries = weights.length ? weights : [['stockMarket', 100]]
  const weightTotal = entries.reduce((sum, [, weight]) => sum + weight, 0)
  return {
    source: weights.length ? 'investmentMix' : 'stockMarket',
    balances: Object.fromEntries(
      RETIREMENT_ASSET_CLASSES.map((type) => [
        type,
        ((entries.find(([name]) => name === type)?.[1] || 0) / weightTotal) * target,
      ]),
    ),
  }
}

/**
 * Nominal annual growth factors of the deterministic retirement, from the scenario assumptions the
 * accumulation already uses (Settings): the investment returns of each type and the Cash return.
 */
export function retirementGrowthFactors({ investmentReturns = {}, cashAnnualReturnPercent = 0 } = {}) {
  return Object.fromEntries(
    RETIREMENT_ASSET_CLASSES.map((type) => [
      type,
      type === 'cash' ?
        compoundReturnFactorForMonths(cashAnnualReturnPercent, 12) :
        deterministicInvestmentGrowthFactor(type, investmentReturns) ** 12,
    ]),
  )
}
