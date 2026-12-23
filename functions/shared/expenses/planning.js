import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import { roundMoneyOrZero } from '../core/money.js'
import { calculateBreakdownVectors, monthlySchedule, monthlyVector } from '../core/breakdown.js'
import { calculateAnnualExpenseAmount, normalizeMonthlyExpenseSchedule } from './calculations.js'
import { moneyForOwnershipScope } from '../core/ownership.js'

/** Planning reads active schedules; financial-year selectors keep applied history separate. */
export function expensePlanningAnnualAmount(items, memberId = 'all', fromMonth = 0) {
  return roundMoneyOrZero(items.reduce((sum, item) => sum + CALENDAR_MONTH_IDS.slice(fromMonth).reduce((subtotal, month) =>
    subtotal + moneyForOwnershipScope(item.monthlyAmounts?.[month] || 0, item.ownership, memberId), 0), 0))
}

/**
 * Unclassified with nothing planned. A visual criterion only: the item still exists, stays
 * eligible for tracking and is reused when the user assigns it a budget again. A subcategory the
 * user explicitly planned at zero (`plannedAtZero`) is not empty: it stays listed.
 */
export function isEmptyUnclassified(item) {
  return item?.isUnclassified === true && item.plannedAtZero !== true && item.estimate?.amount === 0 &&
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
  const result = calculateBreakdownVectors(monthlyVector(original), schedules.map(monthlyVector))
  const { allocated, remaining, total, delta } = Object.fromEntries(
    ['allocated', 'remaining', 'total', 'delta'].map((key) => [key, monthlySchedule(result[key])]),
  )
  const annualMultiplier = calculateAnnualExpenseAmount({ ...source.estimate, amount: 1 })
  const unclassifiedEstimate = { ...source.estimate, amount: roundMoneyOrZero(result.annual.remaining / annualMultiplier) }
  return { original, allocated, remaining, unclassifiedEstimate, total, delta, annual: result.annual }
}
