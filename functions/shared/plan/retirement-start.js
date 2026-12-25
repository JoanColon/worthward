/**
 * Adapter between the accumulation projection of Your Strategy and the retirement engine
 * (`retirement-engine.js`): which month of the projection a retirement year is and what the
 * investment portfolio, the Cash reserve and the Cost of Life are at that month.
 *
 * Convention: the retirement year is a calendar year and retirement starts on 1 January of it. The
 * monthly projection advances in calendar months from the valuation date (`asOfDate`), so a retirement
 * year maps to the projection point of the January of that year. The current year means "retire from
 * today" (month 0, the valuation date). A year before the current one is not valid.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import { RETIREMENT_INVESTMENT_CLASSES } from './retirement-engine.js'

/** The longest accumulation the projection can run (see `normalizeStrategyScenario`). */
export const MAX_RETIREMENT_START_MONTHS = 50 * 12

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
 * Default retirement year: the year of `asOfDate` plus the horizon of the selected Your Strategy
 * scenario (a 15-year scenario in 2026 suggests 2041). It does not depend on any milestone.
 */
export function defaultRetirementYear({ asOfDate, horizonYears = 20 } = {}) {
  const asOf = parseAsOfDate(asOfDate)
  return { year: asOf.year + Math.max(1, Math.round(horizonYears)), source: 'horizon' }
}

/**
 * The retirement starting point from a point of the accumulation projection: the investment
 * portfolio (financial investments only: stock market, fixed income, crypto and other), the Cash
 * reserve, and the Cost of Life the projection shows for that month (nominal, inflation applied
 * once, with the Debt payments behavior of Settings). Investment real estate and Business equity are
 * not part of the portfolio; they are reported in `excluded` so the interface can say so.
 */
export function buildRetirementStart(point) {
  if (!point) throw new RangeError('A projection point is required')
  const balances = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [type, point.investmentBalances?.[type] || 0]),
  )
  return {
    month: point.month,
    balances,
    investmentPortfolio: money(Object.values(balances).reduce((sum, value) => sum + value, 0)),
    cash: money(point.cash || 0),
    annualCost: point.inflationAdjustedAnnualCost,
    inflationFactor: point.inflationFactor,
    excluded: {
      realEstate: money(point.investmentBalances?.realEstate || 0),
      businessEquity: money(point.investmentBalances?.businessEquity || 0),
    },
  }
}

/**
 * Cost basis of each financial class at a projection point. There is no acquisition-cost data, so the
 * position held today is assumed to carry `currentGainPercent[type]` of unrealized gain (an estimate) and
 * the money the strategy invests afterwards enters at its full amount; market appreciation never
 * changes the basis. Dividends reinvested through the return are not added (see D-017), so the basis
 * is slightly low and the gains, and the tax, slightly high.
 */
export function projectedCostBasis({ initialPoint, point, currentGainPercent = {} }) {
  return Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [
      type,
      money(
        (initialPoint?.investmentBalances?.[type] || 0) *
          (1 - Math.min(100, Number(currentGainPercent[type]) || 0) / 100) +
          (point?.investmentContributedBalances?.[type] || 0),
      ),
    ]),
  )
}

/**
 * Spreads a manual starting portfolio over the reference composition, keeping its proportions. Without
 * a usable reference composition the scenario's investment mix is used (stock market when it has
 * none), and `source` says so: it never averages returns or volatilities. Cash and real estate are
 * never part of it.
 */
export function scaleRetirementBalances({ reference = {}, total = 0, investmentMix = {} } = {}) {
  const target = Math.max(0, Number(total) || 0)
  const referenceTotal = RETIREMENT_INVESTMENT_CLASSES.reduce(
    (sum, type) => sum + (reference[type] || 0),
    0,
  )
  if (referenceTotal > 0) {
    return {
      source: 'reference',
      balances: Object.fromEntries(
        RETIREMENT_INVESTMENT_CLASSES.map((type) => [
          type,
          ((reference[type] || 0) / referenceTotal) * target,
        ]),
      ),
    }
  }
  const weights = Object.entries(investmentMix || {})
    .filter(
      ([type, value]) =>
        RETIREMENT_INVESTMENT_CLASSES.includes(type) && Number(value?.allocation) > 0,
    )
    .map(([type, value]) => [type, Number(value.allocation)])
  const entries = weights.length ? weights : [['stockMarket', 100]]
  const weightTotal = entries.reduce((sum, [, weight]) => sum + weight, 0)
  return {
    source: weights.length ? 'investmentMix' : 'stockMarket',
    balances: Object.fromEntries(
      RETIREMENT_INVESTMENT_CLASSES.map((type) => [
        type,
        ((entries.find(([name]) => name === type)?.[1] || 0) / weightTotal) * target,
      ]),
    ),
  }
}
