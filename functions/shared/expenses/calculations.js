/**
 * Canonical expense-model normalization and calculations for frequencies, monthly schedules, classifications, and monthly projected amounts.
 */
import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from '../core/money.js'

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
  const interval = { monthly: 1, every_two_months: 2, quarterly: 3, yearly: 12 }[normalized.frequency]
  const startIndex = CALENDAR_MONTH_IDS.indexOf(normalized.startMonth || 'january')
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month, index) => [
      month,
      index >= startIndex && (index - startIndex) % interval === 0 ?
        normalized.amount :
        0,
    ]),
  )
}

/** Splits an annual expense into twelve months while preserving the exact annual cents total. */
export function distributeAnnualExpenseSchedule(value) {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) return null
  const annualCents = Math.round(amount * 100)
  const monthlyCents = Math.floor(annualCents / CALENDAR_MONTH_IDS.length)
  const remainder = annualCents % CALENDAR_MONTH_IDS.length
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month, index) => [
      month,
      roundMoneyOrZero((monthlyCents + (index < remainder ? 1 : 0)) / 100),
    ]),
  )
}

/** Builds a quick annual schedule, either spread exactly or paid in one selected month. */
export function buildAnnualExpenseSchedule(value, distribution = 'spread') {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) return null
  if (distribution === 'spread') return distributeAnnualExpenseSchedule(amount)
  if (!CALENDAR_MONTH_IDS.includes(distribution)) return null
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [month, month === distribution ? amount : 0]),
  )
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
  return {
    unit,
    amount: unit === 'monthly' ? roundMoneyOrZero(annualAmount / 12) : annualAmount,
    annualAmount,
    distribution: isSpread ? 'spread' : paymentMonth,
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
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [
      month,
      current[month] === previousBaseline[month] ? nextBaseline[month] : current[month],
    ]),
  )
}

/** Validates and rounds all twelve values in an explicit monthly expense schedule. */
export function normalizeMonthlyExpenseSchedule(amounts) {
  if (!amounts || typeof amounts !== 'object' || Array.isArray(amounts)) return null
  const normalized = {}
  for (const month of CALENDAR_MONTH_IDS) {
    const value = normalizeNonNegativeMoneyOrNull(amounts[month])
    if (value === null) return null
    normalized[month] = value
  }
  return normalized
}

/** Sums an explicit monthly schedule, falling back to an amount-frequency estimate. */
export function calculateAnnualExpenseScheduleAmount(amounts, fallbackEstimate = null) {
  const normalized = normalizeMonthlyExpenseSchedule(amounts)
  if (!normalized) return calculateAnnualExpenseAmount(fallbackEstimate)
  return normalizeNonNegativeMoneyOrNull(
    CALENDAR_MONTH_IDS.reduce((total, month) => total + normalized[month], 0),
  )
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
