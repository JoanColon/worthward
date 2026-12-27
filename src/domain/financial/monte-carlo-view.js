/**
 * What the Monte Carlo dialogs of Your Strategy and Retirement show of a simulation result: series by
 * calendar year in the chosen money basis, next to the deterministic projection. It only selects and
 * converts figures; every percentile and probability comes from the engines.
 */
import { roundMoneyOrZero as money } from '../../../functions/shared/core/money.js'
import { calendarYearAtMonth } from '../../utils/chart-time-axis.js'
import { presentValue } from './strategy-view.js'

/** Percentiles of the summary, from the lower to the upper outcome. */
export const SUMMARY_PERCENTILES = Object.freeze(['p10', 'p50', 'p90'])

/**
 * A probability (0-1) as a percentage. A sample never justifies printing a rounded certainty: 0% and
 * 100% are only what happened in no simulation or in all of them.
 */
export function formatProbability(probability, fractionDigits = 0) {
  const step = 10 ** -fractionDigits
  if (probability > 0 && probability < step / 100) return `<${step}%`
  if (probability < 1 && probability > 1 - step / 100) return `>${100 - step}%`
  return `${Number((probability * 100).toFixed(fractionDigits))}%`
}

/** Whether each of `count` consecutive years is labelled in the axis. The first and the last always are. */
export function yearAxisLabels(count, compact = false) {
  const last = count - 1
  let step = 1
  if (last > 12) step = compact && last > 30 ? 10 : 5
  else if (compact && last > 6) step = 2
  return Array.from({ length: count }, (_, index) => {
    if (index === 0 || index === last) return true
    // A label next to the last one would overlap it.
    return index % step === 0 && last - index > step / 2
  })
}

/**
 * Yearly outcomes of Your Strategy. `measure` is `netWorth` or `investments`. A deterministic
 * projection that stops being viable has fewer points: its line ends there (`null`).
 */
export function strategyOutcomes({ result, measure, basis, deterministicPoints, asOfDate }) {
  const netWorth = measure === 'netWorth'
  const { years } = netWorth ? result.netWorth : result
  return {
    points: years.map((entry) => ({
      month: entry.month,
      year: strategyYear(asOfDate, entry.month),
      ...entry[basis],
    })),
    deterministic: years.map(({ month }) => {
      const point = deterministicPoints.find((candidate) => candidate.month === month)
      if (!point) return null
      const value = netWorth ? point.netWorth : point.investmentValue
      return basis === 'real' ? presentValue(value, point) : value
    }),
  }
}

/** Calendar year of a projection month; yearly points keep the month of the valuation date. */
export const strategyYear = (asOfDate, month) => calendarYearAtMonth(asOfDate.slice(0, 4), month)

/**
 * Amounts of a retirement result in the chosen basis. The engine gives real amounts in the money of
 * the start of retirement; the inflation until then, the same for every simulation, takes them to
 * today's money, the reference of Your Strategy.
 */
export function retirementAmounts(statistics, { basis, plan }) {
  if (basis !== 'real') return statistics.nominal
  return Object.fromEntries(
    Object.entries(statistics.real).map(([key, value]) => [
      key,
      value == null ? null : money(value / plan.today.inflationFactor),
    ]),
  )
}

/** Calendar year at the start of retirement (0) and after `years` full years. */
export const retirementCalendarYear = (plan, years) => plan.year + years

/** Investments plus Cash at the start of retirement and after every year of it. */
export function retirementOutcomes({ result, plan, basis }) {
  const [first] = plan.result.years
  const closings = plan.result.years.map(({ investments, cash, closingInflationFactor }) => ({
    value: investments.closing + cash.closing,
    inflationFactor: closingInflationFactor,
  }))
  return {
    points: result.years.map((entry) => ({
      elapsed: entry.year,
      year: retirementCalendarYear(plan, entry.year),
      ...retirementAmounts(entry, { basis, plan }),
    })),
    deterministic: [
      { value: first.investments.opening + first.cash.opening, inflationFactor: 1 },
      ...closings,
    ].map(({ value, inflationFactor }) =>
      basis === 'real' ? money(value / inflationFactor / plan.today.inflationFactor) : value,
    ),
  }
}
