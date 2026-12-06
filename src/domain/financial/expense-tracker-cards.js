import { moneyForOwnershipScope } from '../../../functions/shared/core/ownership.js'
import { expenseTrackerSummary } from '../../../functions/shared/expenses/tracker-ux.js'

/**
 * Presentation view of the Tracker's Record tab. Amounts come from the canonical
 * `expenseTrackerSummary` (monthly FinancialYears snapshot for planned, tracking entries for
 * recorded); this module only groups them per subcategory and derives progress.
 */

/** Entries with the amount that belongs to the member scope; entries without a share are dropped. */
export function scopeTrackingEntries(entries, memberId = 'all') {
  return (entries || [])
    .map((entry) => ({
      ...entry,
      scopedAmount: moneyForOwnershipScope(entry.amount, entry.ownership, memberId),
    }))
    .filter(({ scopedAmount }) => scopedAmount > 0)
}

/**
 * Progress of recorded against planned. Without a positive plan there is no percentage;
 * the bar fill is limited to 100% while `percent` keeps the real value.
 */
export function trackingProgress({ recorded = 0, planned = 0 } = {}) {
  if (!(planned > 0)) return { hasBudget: false, percent: null, fill: 0, over: false }
  const ratio = (recorded / planned) * 100
  return {
    hasBudget: true,
    percent: Math.round(ratio),
    fill: Math.min(100, Math.max(0, ratio)),
    over: recorded > planned,
  }
}

/**
 * One summary per subcategory with the same universe rules as the month totals. `entries` need a
 * `subcategoryId`; `enabledSubcategories` marks which subcategories still accept new records.
 */
export function trackingCardSummaries({
  subcategoryIds,
  enabledSubcategories,
  financialMonth,
  modelItems,
  entries,
  memberId = 'all',
}) {
  const enabled = new Set(enabledSubcategories)
  return Object.fromEntries(
    subcategoryIds.map((id) => {
      const own = entries.filter(({ subcategoryId }) => subcategoryId === id)
      const summary = expenseTrackerSummary({
        financialMonth,
        modelItems,
        enabledSubcategories: enabled.has(id) ? [id] : [],
        entries: own,
        memberId,
      })
      return [
        id,
        {
          ...summary,
          planned: summary.estimated,
          count: scopeTrackingEntries(own, memberId).length,
          progress: trackingProgress({ recorded: summary.recorded, planned: summary.estimated }),
        },
      ]
    }),
  )
}
