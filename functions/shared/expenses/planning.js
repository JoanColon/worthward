import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import { roundMoneyOrZero } from '../core/money.js'
import { calculateAnnualExpenseAmount, normalizeMonthlyExpenseSchedule } from './calculations.js'
import { moneyForOwnershipScope } from '../core/ownership.js'

/** Planning reads active schedules; financial-year selectors keep applied history separate. */
export function expensePlanningAnnualAmount(items, memberId = 'all', fromMonth = 0) {
  return roundMoneyOrZero(items.reduce((sum, item) => sum + CALENDAR_MONTH_IDS.slice(fromMonth).reduce((subtotal, month) =>
    subtotal + moneyForOwnershipScope(item.monthlyAmounts?.[month] || 0, item.ownership, memberId), 0), 0))
}

/** Values the user reviewed, without SDK timestamps or audit metadata. */
export function expensePlanningPreviewState(items, config) {
  return {
    categories: config?.categories || {},
    items: items.map((item) => Object.fromEntries(Object.entries(item).filter(([key]) =>
      !['createdAt', 'createdBy', 'updatedAt', 'updatedBy'].includes(key),
    ))).sort((a, b) => a.id.localeCompare(b.id)),
  }
}

/**
 * Unclassified with nothing planned. A visual criterion only: the item still exists, stays
 * eligible for tracking and is reused when the user assigns it a budget again.
 */
export function isEmptyUnclassified(item) {
  return item?.isUnclassified === true && item.estimate?.amount === 0 &&
    Boolean(normalizeMonthlyExpenseSchedule(item.monthlyAmounts)) &&
    Object.values(item.monthlyAmounts).every((amount) => amount === 0)
}

/** Shared by preview and transaction; twelve-month schedules are authoritative. */
export function calculateExpenseBreakdown(source, items) {
  const original = normalizeMonthlyExpenseSchedule(source?.monthlyAmounts)
  const schedules = items.map((item) => normalizeMonthlyExpenseSchedule(item.monthlyAmounts))
  if (!original || !items.length || schedules.some((schedule) => !schedule)) {
    throw new Error('A complete expense schedule is required')
  }
  const allocated = {}
  const remaining = {}
  const total = {}
  const delta = {}
  for (const month of CALENDAR_MONTH_IDS) {
    allocated[month] = roundMoneyOrZero(schedules.reduce((sum, schedule) => sum + schedule[month], 0))
    remaining[month] = roundMoneyOrZero(Math.max(0, original[month] - allocated[month]))
    total[month] = roundMoneyOrZero(allocated[month] + remaining[month])
    delta[month] = roundMoneyOrZero(total[month] - original[month])
  }
  const sum = (schedule) => roundMoneyOrZero(Object.values(schedule).reduce((a, b) => a + b, 0))
  const annualMultiplier = calculateAnnualExpenseAmount({ ...source.estimate, amount: 1 })
  const unclassifiedEstimate = { ...source.estimate, amount: roundMoneyOrZero(sum(remaining) / annualMultiplier) }
  return { original, allocated, remaining, unclassifiedEstimate, total, delta,
    annual: { original: sum(original), allocated: sum(allocated), remaining: sum(remaining), total: sum(total), delta: sum(delta) } }
}

/** Independent of Firestore map key order. */
export function sameExpensePreview(left, right) {
  const canonical = (value) => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}
