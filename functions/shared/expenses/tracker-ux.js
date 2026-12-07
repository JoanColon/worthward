import { EXPENSE_ENTRY_MODES } from './calculations.js'
import { roundMoneyOrZero } from '../core/money.js'
import { trackingTotal } from './tracking.js'
import { currentFinancialDate } from '../positions/annual-projection.js'
import { moneyForOwnershipScope } from '../core/ownership.js'

/**
 * Activation is a subcategory preference; item eligibility is never persisted separately.
 * Simple totals, detailed items and Unclassified (whatever its budget) can be tracked.
 */
export function isExpenseTrackingEligible(item, config) {
  return Boolean(item) && EXPENSE_ENTRY_MODES.includes(item.entryMode) && item.archived !== true &&
    config?.categories?.[item.categoryId]?.enabled === true
}

export function trackingEntryDate(period, date = new Date()) {
  const today = currentFinancialDate(date)
  return today.startsWith(period) ? today : `${period}-01`
}

/** Tracker records past and current months only; future months remain forecasts. */
export function isFutureTrackingPeriod(period, date = new Date()) {
  return String(period || '') > currentFinancialDate(date).slice(0, 7)
}

export function validTrackingEntryDate(date, period) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date.slice(0, 7) !== period) return false
  const parsed = new Date(`${date}T12:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

/** Compare only snapshot items in enabled groups or with observations this month, including disabled history. */
export function expenseTrackerSummary({ financialMonth, modelItems, config, enabledSubcategories, entries = [], memberId = 'all' }) {
  const recordedIds = new Set(entries.map((entry) => entry.itemId))
  const enabled = new Set(enabledSubcategories)
  const modelById = new Map(modelItems.map((item) => [item.id, item]))
  let estimated = 0
  const included = new Set()
  for (const category of Object.values(financialMonth?.expenses?.categories || {})) {
    for (const [subcategoryId, subcategory] of Object.entries(category.subcategories || {})) {
      for (const [id, snapshot] of Object.entries(subcategory.items || {})) {
        const model = modelById.get(id)
        if (!recordedIds.has(id) && (!enabled.has(subcategoryId) || !isExpenseTrackingEligible(model, config))) continue
        included.add(id)
        estimated += memberId === 'all' ? snapshot.estimated || 0 : snapshot.estimatedMemberValues?.[memberId] || 0
      }
    }
  }
  const recorded = trackingTotal(entries.map((entry) => ({ ...entry, amount: moneyForOwnershipScope(entry.amount, entry.ownership, memberId) })))
  const incomplete = [...recordedIds].some((id) => !included.has(id))
  estimated = roundMoneyOrZero(estimated)
  return { recorded, estimated, difference: incomplete ? null : roundMoneyOrZero(estimated - recorded), incomplete, itemCount: included.size }
}
