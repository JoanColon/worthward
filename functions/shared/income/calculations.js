/**
 * Canonical income-model normalization and calculations for annual totals, disposable income, breakdowns, and monthly distribution.
 */
import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from '../core/money.js'
import {
  DISTRIBUTION_IRREGULAR,
  DISTRIBUTION_SPREAD,
  PAYMENT_CYCLE_INTERVALS,
  buildAnnualDistributionSchedule,
  buildCycleSchedule,
  normalizeMonthlyAmounts,
  scaleMonthlyPattern,
  spreadAnnualAmount,
  summarizeAllocation,
  sumMonthlyAmounts,
} from '../core/payment-schedule.js'

export const RECURRING_INCOME_FREQUENCIES = Object.freeze(['monthly', 'quarterly', 'yearly'])
const INCOME_CALCULATION_MODES = Object.freeze([
  'annual_salary',
  'monthly_schedule',
  'recurring',
  'one_time',
])
/**
 * Temporal distribution of a recurring income (all optional; absent means the legacy behavior):
 * - absent / 'spread': the annual amount is divided evenly over the twelve months;
 * - 'frequency': one payment per period, anchored on `startMonth` (monthly and quarterly);
 * - a month id: the whole annual amount lands in that month (yearly);
 * - 'irregular': `monthlyWeights` is a relative monthly pattern scaled to the annual amount (yearly).
 * `monthlyWeights` is a pattern, not a second source of the annual amount: the amount stays in
 * `amount`, so an externally managed annual amount can change without losing the user's pattern.
 */
export const INCOME_FREQUENCY_DISTRIBUTION = 'frequency'
const FREQUENCY_MULTIPLIERS = Object.freeze({ monthly: 12, quarterly: 4, yearly: 1 })

/** Normalizes the percentage of an income amount that is available for household planning. */
export function normalizeDisposableIncomePercent(value, fallback = null) {
  if (value == null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 100) return null
  return Math.round((number + Number.EPSILON) * 1000) / 1000
}

/** Validates and canonicalizes one supported income calculation model. */
export function normalizeIncomeCalculationModel(calculation) {
  if (!INCOME_CALCULATION_MODES.includes(calculation?.mode)) return null
  if (calculation.mode === 'annual_salary') {
    const annualAmount = normalizeNonNegativeMoneyOrNull(calculation.annualAmount)
    const paymentsPerYear = normalizePositiveInteger(calculation.paymentsPerYear)
    return annualAmount === null || paymentsPerYear === null ?
      null :
      { mode: 'annual_salary', annualAmount, paymentsPerYear }
  }
  if (calculation.mode === 'monthly_schedule') {
    const monthlyAmount = normalizeNonNegativeMoneyOrNull(calculation.monthlyAmount)
    if (monthlyAmount === null || !isPlainObject(calculation.extrasByMonth)) return null
    const extrasByMonth = {}
    for (const [month, value] of Object.entries(calculation.extrasByMonth)) {
      const amount = normalizeNonNegativeMoneyOrNull(value)
      if (!CALENDAR_MONTH_IDS.includes(month) || amount === null) return null
      if (amount > 0) extrasByMonth[month] = amount
    }
    return { mode: 'monthly_schedule', monthlyAmount, extrasByMonth }
  }
  const amount = normalizeNonNegativeMoneyOrNull(calculation.amount)
  if (amount === null) return null
  if (calculation.mode === 'one_time') {
    const month = CALENDAR_MONTH_IDS.includes(calculation.month) ? calculation.month : 'january'
    return { mode: 'one_time', amount, month }
  }
  if (!RECURRING_INCOME_FREQUENCIES.includes(calculation.frequency)) return null
  const normalized = { mode: 'recurring', amount, frequency: calculation.frequency }
  return normalizeRecurringDistribution(calculation, normalized)
}

/** Adds the optional temporal distribution to a normalized recurring income, or rejects it. */
function normalizeRecurringDistribution(calculation, normalized) {
  const { distribution } = calculation
  if (distribution == null) return normalized
  const yearly = normalized.frequency === 'yearly'
  if (distribution === DISTRIBUTION_SPREAD) return { ...normalized, distribution }
  if (distribution === INCOME_FREQUENCY_DISTRIBUTION) {
    if (yearly) return null
    if (calculation.startMonth != null && !CALENDAR_MONTH_IDS.includes(calculation.startMonth)) {
      return null
    }
    return {
      ...normalized,
      distribution,
      ...(calculation.startMonth ? { startMonth: calculation.startMonth } : {}),
    }
  }
  if (!yearly) return null
  if (CALENDAR_MONTH_IDS.includes(distribution)) return { ...normalized, distribution }
  if (distribution === DISTRIBUTION_IRREGULAR) {
    const monthlyWeights = normalizeMonthlyAmounts(calculation.monthlyWeights)
    return monthlyWeights ? { ...normalized, distribution, monthlyWeights } : null
  }
  return null
}

/** Calculates the annual amount represented by a validated income model. */
export function calculateAnnualIncomeAmount(calculation) {
  const normalized = normalizeIncomeCalculationModel(calculation)
  if (!normalized) return null
  if (normalized.mode === 'annual_salary') return normalized.annualAmount
  if (normalized.mode === 'monthly_schedule') {
    return normalizeNonNegativeMoneyOrNull(
      normalized.monthlyAmount * 12 +
        Object.values(normalized.extrasByMonth).reduce((total, value) => total + value, 0),
    )
  }
  if (normalized.mode === 'one_time') return normalized.amount
  return normalizeNonNegativeMoneyOrNull(
    normalized.amount * FREQUENCY_MULTIPLIERS[normalized.frequency],
  )
}

/** Returns annual, per-payment, and monthly-average values useful for presenting an income model. */
export function calculateIncomeBreakdown(calculation) {
  const normalized = normalizeIncomeCalculationModel(calculation)
  const annualValue = calculateAnnualIncomeAmount(normalized)
  if (!normalized || annualValue === null) return null
  if (normalized.mode === 'annual_salary') {
    return {
      annualValue,
      perPayment: normalizeNonNegativeMoneyOrNull(annualValue / normalized.paymentsPerYear),
      monthlyAverage: normalizeNonNegativeMoneyOrNull(annualValue / 12),
    }
  }
  return { annualValue, monthlyAverage: normalizeNonNegativeMoneyOrNull(annualValue / 12) }
}

/** Expands any income calculation into its twelve calendar-month amounts, exact to the cent. */
export function calculateIncomeMonthlySchedule(calculation) {
  // Projection tolerates partially stored models, as it always has: absent extras count as zero.
  if (calculation?.mode === 'monthly_schedule') {
    return Object.fromEntries(
      CALENDAR_MONTH_IDS.map((month) => [
        month,
        roundMoneyOrZero(
          (Number(calculation.monthlyAmount) || 0) + (Number(calculation.extrasByMonth?.[month]) || 0),
        ),
      ]),
    )
  }
  const normalized = normalizeIncomeCalculationModel(calculation)
  if (!normalized) {
    const legacyAnnual = (Number(calculation?.amount) || 0) * (FREQUENCY_MULTIPLIERS[calculation?.frequency] || 0)
    return spreadAnnualAmount(legacyAnnual)
  }
  if (normalized.mode === 'annual_salary') return spreadAnnualAmount(normalized.annualAmount)
  if (normalized.mode === 'one_time') {
    return buildAnnualDistributionSchedule(normalized.amount, normalized.month)
  }
  const annual = calculateAnnualIncomeAmount(normalized)
  const { distribution } = normalized
  if (distribution === INCOME_FREQUENCY_DISTRIBUTION) {
    return buildCycleSchedule(
      normalized.amount,
      PAYMENT_CYCLE_INTERVALS[normalized.frequency],
      normalized.startMonth,
    )
  }
  if (distribution === DISTRIBUTION_IRREGULAR) {
    return scaleMonthlyPattern(normalized.monthlyWeights, annual) || spreadAnnualAmount(0)
  }
  return buildAnnualDistributionSchedule(annual, distribution || DISTRIBUTION_SPREAD)
}

/**
 * Reads any stored income as an annual amount plus the temporal distribution that reproduces its
 * schedule exactly: `spread`, a month id (the whole amount lands there) or `irregular` with its
 * monthly amounts. Forms use it to open historical models (a monthly dividend, a one-time income, a
 * quarterly payment) under the annual-amount vocabulary without changing a single monthly figure.
 * Returns null when the stored calculation is not a valid model.
 */
export function describeAnnualIncomeDistribution(calculation) {
  const normalized = normalizeIncomeCalculationModel(calculation)
  if (!normalized) return null
  const annualAmount = calculateAnnualIncomeAmount(normalized)
  if (normalized.mode === 'one_time') return { annualAmount, distribution: normalized.month }
  if (normalized.mode === 'recurring') {
    const { distribution } = normalized
    if (!distribution || distribution === DISTRIBUTION_SPREAD) {
      return { annualAmount, distribution: DISTRIBUTION_SPREAD }
    }
    if (CALENDAR_MONTH_IDS.includes(distribution)) return { annualAmount, distribution }
    if (distribution === DISTRIBUTION_IRREGULAR) {
      return { annualAmount, distribution, monthlyWeights: normalized.monthlyWeights }
    }
  }
  const schedule = calculateIncomeMonthlySchedule(normalized)
  const spread = spreadAnnualAmount(annualAmount)
  if (CALENDAR_MONTH_IDS.every((month) => schedule[month] === spread[month])) {
    return { annualAmount, distribution: DISTRIBUTION_SPREAD }
  }
  return { annualAmount, distribution: DISTRIBUTION_IRREGULAR, monthlyWeights: schedule }
}

/**
 * Recognizes a schedule that pays one same amount in some months and nothing in the rest.
 * Returns `{ monthlyAmount, months }` (calendar order) or null for any other shape.
 */
export function detectMonthlyPaymentPattern(schedule) {
  const normalized = normalizeMonthlyAmounts(schedule)
  if (!normalized) return null
  const months = CALENDAR_MONTH_IDS.filter((month) => normalized[month] > 0)
  if (!months.length) return null
  const [monthlyAmount] = months.map((month) => normalized[month])
  return months.every((month) => normalized[month] === monthlyAmount) ?
      { monthlyAmount, months } :
      null
}

/**
 * Builds the stored calculation of a rent paid every month in the given months. All twelve months
 * is the plain monthly recurring income; any other selection is persisted as an irregular
 * distribution whose amounts add up exactly to the annual amount. An invalid amount is passed
 * through so the normalizer rejects it.
 */
export function buildMonthlyRentCalculation(monthlyAmount, months) {
  const amount = normalizeNonNegativeMoneyOrNull(monthlyAmount)
  const selected = CALENDAR_MONTH_IDS.filter((month) => months?.includes(month))
  if (amount === null || selected.length === CALENDAR_MONTH_IDS.length) {
    return { mode: 'recurring', amount: monthlyAmount, frequency: 'monthly' }
  }
  const monthlyWeights = Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [month, selected.includes(month) ? amount : 0]),
  )
  return {
    mode: 'recurring',
    amount: sumMonthlyAmounts(monthlyWeights),
    frequency: 'yearly',
    distribution: DISTRIBUTION_IRREGULAR,
    monthlyWeights,
  }
}

/**
 * Reads a stored income under the three rental methods without changing a single monthly figure:
 * - `monthly`: a monthly recurring income, or any schedule paying one amount in some months;
 * - `annual`: an annual amount spread evenly over the twelve months;
 * - `irregular`: anything else, keeping its monthly amounts.
 * Returns null when the stored calculation is not a valid model.
 */
export function describeRentalIncome(calculation) {
  const normalized = normalizeIncomeCalculationModel(calculation)
  if (!normalized) return null
  const annualAmount = calculateAnnualIncomeAmount(normalized)
  const all = [...CALENDAR_MONTH_IDS]
  if (
    normalized.mode === 'recurring' &&
    normalized.frequency === 'monthly' &&
    !normalized.distribution
  ) {
    return { method: 'monthly', monthlyAmount: normalized.amount, months: all, annualAmount }
  }
  const described = describeAnnualIncomeDistribution(normalized)
  if (described.distribution === DISTRIBUTION_SPREAD) return { method: 'annual', annualAmount }
  const schedule = described.monthlyWeights || calculateIncomeMonthlySchedule(normalized)
  const pattern = detectMonthlyPaymentPattern(schedule)
  if (pattern) return { method: 'monthly', ...pattern, annualAmount }
  return { method: 'irregular', annualAmount, monthlyWeights: schedule }
}

/**
 * Compares an irregular income's monthly allocation with its annual amount.
 * Returns null for any other distribution, which always adds up by construction.
 */
export function summarizeIncomeAllocation(calculation) {
  const normalized = normalizeIncomeCalculationModel(calculation)
  if (normalized?.distribution !== DISTRIBUTION_IRREGULAR) return null
  return summarizeAllocation(normalized.monthlyWeights, calculateAnnualIncomeAmount(normalized))
}

/**
 * Calculates the projected amount for a specific zero-based calendar month.
 * Annual values are distributed in cents, with the remainder assigned to the earliest months.
 */
export function calculateIncomeAmountForMonth(calculation, monthIndex) {
  const schedule = calculateIncomeMonthlySchedule(calculation)
  return schedule?.[CALENDAR_MONTH_IDS[monthIndex]] ?? 0
}

/**
 * Splits a monthly income schedule into the available and reinvested parts of each month.
 * Reinvested is the remainder of the rounded available amount, so for every month and for the year
 * available + reinvested equals the income exactly. This is a presentation split; the projection
 * keeps applying the disposable percentage itself.
 */
export function splitIncomeByDisposablePercentage(schedule, disposablePercentage) {
  const percentage = normalizeDisposableIncomePercent(disposablePercentage, 100) ?? 100
  const normalized = normalizeMonthlyAmounts(schedule)
  if (!normalized) return null
  const disposable = {}
  const reinvested = {}
  for (const month of CALENDAR_MONTH_IDS) {
    disposable[month] = roundMoneyOrZero((normalized[month] * percentage) / 100)
    reinvested[month] = roundMoneyOrZero(normalized[month] - disposable[month])
  }
  return { disposable, reinvested }
}

/**
 * Builds a linked dividend income's calculation for a newly imported annual amount.
 * The sheet only provides the annual amount; the temporal distribution (spread, a payment month or
 * an irregular monthly pattern) belongs to the income and is carried over untouched, so a pattern
 * survives amount changes, including a temporary zero.
 */
export function linkedDividendCalculation(income, annualAmount) {
  const { distribution, monthlyWeights } = income?.calculation || {}
  return {
    mode: 'recurring',
    amount: annualAmount,
    frequency: 'yearly',
    ...(distribution ? { distribution } : {}),
    ...(distribution === 'irregular' && monthlyWeights ? { monthlyWeights } : {}),
  }
}

/**
 * Returns a positive integer or null for invalid input.
 */
function normalizePositiveInteger(value) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/**
 * Reports whether a value is a non-array object.
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
