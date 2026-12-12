/**
 * Ordinary month close: moves the deterministic valuations of an open month to its last day.
 * Only the value of items that an active model controls (mortgages and versioned real estate) can
 * change, and only when nothing allows doubt about the model that produced the recorded value:
 * the source document must not have been written since the month ended, and the current model must
 * still reproduce the recorded value at the recorded date. Otherwise the recorded value is kept
 * rather than inventing history. Items, categories, ownership proportions, flows and reconciliations
 * are never touched; no other section is rebuilt from the model.
 */
import { isCanonicalDate, startOfFinancialDayMillis } from '../core/dates.js'
import { timestampMillis } from '../billing/entitlements.js'
import { calculateManagedValuesAt } from './position-calculations.js'
import { correctHistoricalItem, historicalItemOf } from './history-correction.js'

const SECTIONS = ['assets', 'liabilities']
const CENT = 0.005

/** Last calendar day (YYYY-MM-DD) of a YYYY-MM period. */
export function lastDayOfPeriod(period) {
  const [year, month] = period.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

function nextDate(date) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

/** Returns `{ month, refreshed }`: the closed-month snapshot and the refreshed `section:id` pairs. */
export function applyClosingValuations(
  month,
  { period, assets = [], liabilities = [], workspaceEntitlement },
) {
  const monthEnd = lastDayOfPeriod(period)
  const recordedAt = month?.positionAsOf
  if (!isCanonicalDate(recordedAt) || recordedAt >= monthEnd) return { month, refreshed: [] }

  const nextDay = nextDate(monthEnd)
  const monthEndedAt = startOfFinancialDayMillis(nextDay)
  // A Pro change after the month ended cannot be attributed to the month: keep what was recorded.
  const entitlementWrittenAt = timestampMillis(workspaceEntitlement?.updatedAt)
  if (entitlementWrittenAt >= monthEndedAt) return { month, refreshed: [] }
  const sources = { assets, liabilities }
  const common = { assets, liabilities, workspaceEntitlement }
  // Assets and liabilities may have been refreshed on different days of the month, so the recorded
  // value may match the model at any date from the first day up to `positionAsOf`.
  const monthStart = `${period}-01`
  const recordedDates = []
  for (let day = monthStart; day <= recordedAt; day = nextDate(day)) recordedDates.push(day)
  const atRecorded = recordedDates.map((asOfDate) =>
    calculateManagedValuesAt({ ...common, asOfDate }),
  )
  const atMonthEnd = calculateManagedValuesAt({ ...common, asOfDate: monthEnd })

  let next = month
  const refreshed = []
  for (const section of SECTIONS) {
    for (const source of sources[section]) {
      if (!(source.id in atMonthEnd[section])) continue
      // The model may only be trusted for the month if it was last written before the month ended.
      const writtenAt = timestampMillis(source.updatedAt)
      if (!(writtenAt > 0 && writtenAt < monthEndedAt)) continue
      const recorded = historicalItemOf(next[section], source.id)
      if (!recorded) continue
      // The model must still reproduce what was recorded: same parameters and same Pro entitlement.
      const reproduced = atRecorded.some(
        (values) => Math.abs(values[section][source.id] - Number(recorded.total)) <= CENT,
      )
      if (!reproduced) continue
      const value = atMonthEnd[section][source.id]
      if (Math.abs(value - Number(recorded.total)) < CENT) continue
      try {
        next = correctHistoricalItem(next, { section, itemId: source.id, value })
        refreshed.push(`${section}:${source.id}`)
      } catch {
        // Ownership or shape cannot be determined from the snapshot: keep the recorded value.
      }
    }
  }
  return refreshed.length ?
    { month: { ...next, positionAsOf: monthEnd }, refreshed } :
    { month, refreshed }
}
