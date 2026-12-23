/**
 * Canonical expense-model normalization and calculations for frequencies, monthly schedules, classifications, and monthly projected amounts.
 */
import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from '../core/money.js'
import {
  PAYMENT_CYCLE_INTERVALS,
  buildAnnualDistributionSchedule,
  buildCycleSchedule,
  normalizeMonthlyAmounts,
  spreadAnnualAmount,
  sumMonthlyAmounts,
} from '../core/payment-schedule.js'

export const EXPENSE_FREQUENCIES = Object.freeze([
  'monthly',
  'every_two_months',
  'quarterly',
  'yearly',
  'irregular',
])
/** Frequencies whose payments fall on specific calendar months. */
export const EXPENSE_START_MONTH_FREQUENCIES = Object.freeze(['every_two_months', 'quarterly', 'yearly'])
export const EXPENSE_ENTRY_MODES = Object.freeze(['simple', 'detailed'])
export const EXPENSE_VARIABILITIES = Object.freeze(['fixed', 'variable'])
export const EXPENSE_RECURRENCES = Object.freeze(['recurring', 'occasional'])
export const EXPENSE_NECESSITIES = Object.freeze(['essential', 'lifestyle'])
const ANNUAL_MULTIPLIERS = Object.freeze({
  monthly: 12,
  every_two_months: 6,
  quarterly: 4,
  yearly: 1,
  irregular: 1,
})

/** Validates and canonicalizes an amount-frequency expense estimate. */
export function normalizeExpenseEstimateModel(estimate) {
  const amount = normalizeNonNegativeMoneyOrNull(estimate?.amount)
  if (amount === null || !EXPENSE_FREQUENCIES.includes(estimate?.frequency)) return null
  const normalized = { amount, frequency: estimate.frequency }
  if (EXPENSE_START_MONTH_FREQUENCIES.includes(estimate.frequency)) {
    if (estimate.startMonth != null && !CALENDAR_MONTH_IDS.includes(estimate.startMonth)) return null
    if (estimate.startMonth) normalized.startMonth = estimate.startMonth
  }
  return normalized
}

/**
 * Estimate persisted for the expense form's choices. `spread` (an even yearly distribution) and
 * `irregular` are form modes, not calendar months: they never reach `startMonth`.
 */
export function formExpenseEstimate(amount, frequency, startMonth) {
  if (frequency === 'yearly' && startMonth === 'irregular') return { amount, frequency: 'irregular' }
  if (frequency === 'yearly' && startMonth === 'spread') return { amount, frequency }
  return { amount, frequency, startMonth }
}

/** Calculates the annual amount represented by an expense estimate. */
export function calculateAnnualExpenseAmount(estimate) {
  const normalized = normalizeExpenseEstimateModel(estimate)
  if (!normalized) return null
  return normalizeNonNegativeMoneyOrNull(normalized.amount * ANNUAL_MULTIPLIERS[normalized.frequency])
}

/** Expands a recurring estimate into its twelve scheduled calendar-month amounts. */
export function buildMonthlyExpenseSchedule(estimate) {
  const normalized = normalizeExpenseEstimateModel(estimate)
  if (!normalized) return null
  if (normalized.frequency === 'irregular') {
    return Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
  }
  return buildCycleSchedule(
    normalized.amount,
    PAYMENT_CYCLE_INTERVALS[normalized.frequency],
    normalized.startMonth,
  )
}

/** Splits an annual expense into twelve months while preserving the exact annual cents total. */
export function distributeAnnualExpenseSchedule(value) {
  return spreadAnnualAmount(value)
}

/** Builds a quick annual schedule, either spread exactly or paid in one selected month. */
export function buildAnnualExpenseSchedule(value, distribution = 'spread') {
  return buildAnnualDistributionSchedule(value, distribution)
}

/** Describes an existing schedule for quick entry without rewriting its temporal distribution. */
export function describeExpenseQuickEstimate(expense, preferredUnit = null) {
  const schedule = normalizeMonthlyExpenseSchedule(expense?.monthlyAmounts)
  if (!schedule) return null
  const annualAmount = calculateAnnualExpenseScheduleAmount(schedule)
  const uniformAmount = schedule[CALENDAR_MONTH_IDS[0]]
  const isUniform = CALENDAR_MONTH_IDS.every((month) => schedule[month] === uniformAmount)
  const spread = distributeAnnualExpenseSchedule(annualAmount)
  const isSpread = CALENDAR_MONTH_IDS.every((month) => schedule[month] === spread[month])
  const nonZeroMonths = CALENDAR_MONTH_IDS.filter((month) => schedule[month] !== 0)
  let paymentMonth = null
  if (nonZeroMonths.length === 1 && schedule[nonZeroMonths[0]] === annualAmount) {
    paymentMonth = nonZeroMonths[0]
  }
  const inferredUnit = isUniform && expense?.estimate?.frequency === 'monthly' ? 'monthly' : 'yearly'
  const unit = preferredUnit || inferredUnit
  // A zero amount carries no payment month in its schedule: the estimate's start month holds it.
  const startMonth = expense?.estimate?.startMonth
  const holdsPaymentMonth =
    annualAmount === 0 &&
    expense?.estimate?.frequency === 'yearly' &&
    CALENDAR_MONTH_IDS.includes(startMonth)
  const zeroPaymentMonth = holdsPaymentMonth ? startMonth : null
  return {
    unit,
    amount: unit === 'monthly' ? roundMoneyOrZero(annualAmount / 12) : annualAmount,
    annualAmount,
    distribution: zeroPaymentMonth || (isSpread ? 'spread' : paymentMonth),
    custom: !isUniform && !isSpread && !paymentMonth,
    uniform: isUniform,
  }
}

/**
 * Preserves manual month overrides while replacing amounts that still match the old estimate.
 * `buildBaseline` lets callers describe distributions an estimate cannot, such as an annual spread.
 */
export function updateMonthlyExpenseSchedule(
  amounts,
  previousEstimate,
  nextEstimate,
  buildBaseline = buildMonthlyExpenseSchedule,
) {
  const current = normalizeMonthlyExpenseSchedule(amounts)
  const previousBaseline = buildBaseline(previousEstimate)
  const nextBaseline = buildBaseline(nextEstimate)
  if (!nextBaseline) return null
  if (!current || !previousBaseline) return nextBaseline
  // An irregular schedule is entered by hand: entering it keeps the calendar already in place,
  // and leaving it regenerates the automatic one without carrying incompatible overrides.
  if (nextEstimate?.frequency === 'irregular') return current
  if (previousEstimate?.frequency === 'irregular') return nextBaseline
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [
      month,
      current[month] === previousBaseline[month] ? nextBaseline[month] : current[month],
    ]),
  )
}

/** Validates and rounds all twelve values in an explicit monthly expense schedule. */
export function normalizeMonthlyExpenseSchedule(amounts) {
  return normalizeMonthlyAmounts(amounts)
}

/** Sums an explicit monthly schedule, falling back to an amount-frequency estimate. */
export function calculateAnnualExpenseScheduleAmount(amounts, fallbackEstimate = null) {
  const total = sumMonthlyAmounts(amounts)
  return total === null ? calculateAnnualExpenseAmount(fallbackEstimate) : total
}

/** Validates the behavioral attributes attached to an expense. */
export function normalizeExpenseClassification({ variability, recurrence, necessity }) {
  if (!EXPENSE_VARIABILITIES.includes(variability)) return null
  if (!EXPENSE_RECURRENCES.includes(recurrence)) return null
  if (necessity != null && !EXPENSE_NECESSITIES.includes(necessity)) return null
  return { variability, recurrence, necessity: necessity ?? null }
}

/** Resolves an expense's projected amount for a named month, honoring explicit month overrides. */
export function calculateExpenseAmountForMonth(expense, monthName) {
  if (expense?.monthlyAmounts && Object.hasOwn(expense.monthlyAmounts, monthName)) {
    return normalizeNonNegativeMoneyOrNull(expense.monthlyAmounts[monthName]) || 0
  }
  const schedule = buildMonthlyExpenseSchedule(expense?.estimate)
  return schedule?.[monthName] || 0
}
