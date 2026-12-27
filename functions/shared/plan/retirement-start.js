/**
 * Adapter between the accumulation projection of Your Strategy and the retirement engine
 * (`retirement-engine.js`): which month of the projection a retirement year is and what the
 * investment portfolio, the Cash reserve and the Cost of Life are at that month.
 *
 * Convention: the retirement year is a calendar year and retirement starts on 1 January of it. The
 * monthly projection advances in calendar months from the valuation date (`asOfDate`), so a retirement
 * year maps to the projection point of the January of that year. The 1 January of the current year has
 * already passed, so the first valid year is the next one.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import { compoundReturnFactorForMonths } from '../core/rates.js'
import { debtInstallment, finalSettlement, openDebtTracks } from './debt-payoff-plan.js'
import { RETIREMENT_INVESTMENT_CLASSES } from './retirement-engine.js'

/** The longest accumulation the projection can run (see `normalizeStrategyScenario`). */
export const MAX_RETIREMENT_START_MONTHS = 50 * 12

function parseAsOfDate(asOfDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(asOfDate || ''))
  if (!match) throw new RangeError('A valid valuation date (YYYY-MM-DD) is required')
  return { year: Number(match[1]), month: Number(match[2]) }
}

/** The first year retirement can start in: the one after the valuation date. */
export function minimumRetirementYear(asOfDate) {
  return parseAsOfDate(asOfDate).year + 1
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
  if (year < minimumRetirementYear(asOfDate)) {
    return { valid: false, reason: 'yearTooEarly', month: null }
  }
  // Months from the valuation month to January of the retirement year.
  const month = (year - asOf.year) * 12 + (1 - asOf.month)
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
 * once). `recurringCost` is the part that is not debt. Investment real estate and Business equity are
 * not part of the portfolio; they are reported in `excluded` so the interface can say so.
 */
export function buildRetirementStart(point) {
  if (!point) throw new RangeError('A projection point is required')
  const balances = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [type, point.balances?.[type] || 0]),
  )
  return {
    month: point.month,
    balances,
    investmentPortfolio: money(Object.values(balances).reduce((sum, value) => sum + value, 0)),
    cash: money(point.cash || 0),
    annualCost: money(point.costOfLife * 12),
    recurringCost: money(point.recurringExpenses * 12),
    excluded: {
      realEstate: money(point.balances?.realEstate || 0),
      businessEquity: money(point.balances?.businessEquity || 0),
    },
  }
}

/**
 * Annual debt payments of the retirement, for the debts that are still open when it starts. Only the
 * contractual installments are paid (the extra payments of the strategy stop), and only the part an
 * expense already records (`linkedPayment`): the rest is in the Cost of Life. They are fixed nominal
 * amounts. With `spend`, the installment of a repaid debt goes on as spending and grows with
 * `inflationPercent` from the following month. What the last installment asks for beyond the regular one
 * is added to its year.
 *
 * `balances` are the balances at `month`, by debt id (`debts` of a projection point).
 */
export function retirementDebtPayments({
  debts = [],
  balances = {},
  month = 0,
  years,
  spendsFreedPayments = false,
  inflationPercent = 0,
}) {
  const { tracks } = openDebtTracks(
    debts.map((debt) => ({
      ...debt,
      balance: balances[debt.id] || 0,
      remainingPayments: Number.isInteger(debt.remainingPayments) ?
        Math.max(0, debt.remainingPayments - month) :
        null,
    })),
  )
  const linked = new Map(debts.map(({ id, linkedPayment }) => [id, Number(linkedPayment) || 0]))
  const payments = Array.from({ length: years }, () => 0)
  let monthlyInstallments = 0
  for (const track of tracks) {
    const amount = Math.min(track.monthlyPayment, linked.get(track.id))
    monthlyInstallments += amount
    let repaidIn = null
    for (let index = 1; index <= years * 12; index += 1) {
      const year = Math.ceil(index / 12) - 1
      const installment = debtInstallment(track, index)
      if (installment) {
        track.balance = installment.remainingBalance
        // With `spend`, what the last installment leaves over is spent too.
        payments[year] += spendsFreedPayments ? amount : Math.min(amount, installment.payment)
        payments[year] += finalSettlement(track, installment)
        if (!(track.balance > 0)) repaidIn = index
      } else if (spendsFreedPayments) {
        payments[year] += amount * compoundReturnFactorForMonths(inflationPercent, index - repaidIn - 1)
      } else break
    }
  }
  return { payments, monthlyInstallments, ids: tracks.map(({ id }) => id) }
}

/**
 * Cost basis of each financial class at a projection point. There is no acquisition-cost data, so the
 * position held today is assumed to carry `currentGainPercent[type]` of unrealized gain (an estimate).
 * What the projection adds to its own basis (contributions and reinvested net income) enters at its
 * full amount; market appreciation never changes the basis.
 */
export function projectedCostBasis({ initialPoint, point, currentGainPercent = {} }) {
  return Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => {
      const gain = (initialPoint?.balances?.[type] || 0) *
        (Math.min(100, Number(currentGainPercent[type]) || 0) / 100)
      return [type, money((point?.costBasis?.[type] || 0) - gain)]
    }),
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
