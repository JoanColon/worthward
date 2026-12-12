/* global BigInt */
/**
 * Canonical temporal distribution of an annual amount over the twelve calendar months.
 * Income and Expenses share these rules; neither one owns how an amount is spread, placed,
 * cycled or scaled, only where the annual amount comes from and how it is treated financially.
 * All arithmetic is exact in cents.
 */
import { CALENDAR_MONTH_IDS } from './calendar-months.js'
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from './money.js'

export const DISTRIBUTION_SPREAD = 'spread'
export const DISTRIBUTION_IRREGULAR = 'irregular'
/** Payments recur every N months starting from a reference month. */
export const PAYMENT_CYCLE_INTERVALS = Object.freeze({
  monthly: 1,
  every_two_months: 2,
  quarterly: 3,
  yearly: 12,
})

const toCents = (value) => Math.round(roundMoneyOrZero(value) * 100)
const fromCents = (cents) => roundMoneyOrZero(cents / 100)

/** Reports whether a value is a distribution of an annual amount (spread, irregular or a month). */
export function isAnnualDistribution(value) {
  return (
    value === DISTRIBUTION_SPREAD ||
    value === DISTRIBUTION_IRREGULAR ||
    CALENDAR_MONTH_IDS.includes(value)
  )
}

/** Splits an annual amount into twelve months, giving the cent remainder to the earliest months. */
export function spreadAnnualAmount(value) {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) return null
  const annualCents = toCents(amount)
  const base = Math.floor(annualCents / CALENDAR_MONTH_IDS.length)
  const remainder = annualCents % CALENDAR_MONTH_IDS.length
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month, index) => [month, fromCents(base + (index < remainder ? 1 : 0))]),
  )
}

/** Places the whole annual amount in one calendar month. */
export function placeAnnualAmountInMonth(value, month) {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null || !CALENDAR_MONTH_IDS.includes(month)) return null
  return Object.fromEntries(CALENDAR_MONTH_IDS.map((id) => [id, id === month ? amount : 0]))
}

/**
 * Repeats a payment every `interval` months. The start month is the reference of the recurring
 * cycle, not an enrolment date: earlier months of the year still carry the cycle's payments.
 */
export function buildCycleSchedule(amount, interval, startMonth = 'january') {
  const normalized = normalizeNonNegativeMoneyOrNull(amount)
  if (normalized === null || !Number.isInteger(interval) || interval < 1) return null
  const startIndex = Math.max(0, CALENDAR_MONTH_IDS.indexOf(startMonth))
  return Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month, index) => [
      month,
      (((index - startIndex) % interval) + interval) % interval === 0 ? normalized : 0,
    ]),
  )
}

/** Builds the schedule of an annual amount for an automatic distribution (spread or one month). */
export function buildAnnualDistributionSchedule(annualAmount, distribution = DISTRIBUTION_SPREAD) {
  if (distribution === DISTRIBUTION_SPREAD) return spreadAnnualAmount(annualAmount)
  return placeAnnualAmountInMonth(annualAmount, distribution)
}

/** Validates twelve non-negative amounts keyed by month. */
export function normalizeMonthlyAmounts(amounts) {
  if (!amounts || typeof amounts !== 'object' || Array.isArray(amounts)) return null
  const normalized = {}
  for (const month of CALENDAR_MONTH_IDS) {
    const value = normalizeNonNegativeMoneyOrNull(amounts[month])
    if (value === null) return null
    normalized[month] = value
  }
  return normalized
}

/** Sums a monthly schedule exactly. */
export function sumMonthlyAmounts(amounts) {
  const normalized = normalizeMonthlyAmounts(amounts)
  if (!normalized) return null
  return fromCents(CALENDAR_MONTH_IDS.reduce((total, month) => total + toCents(normalized[month]), 0))
}

/**
 * Compares a monthly allocation with the annual amount it must reach.
 * `remaining` is positive while amount is still unassigned and negative once over-allocated.
 */
export function summarizeAllocation(amounts, annualAmount) {
  const allocated = sumMonthlyAmounts(amounts)
  const annual = normalizeNonNegativeMoneyOrNull(annualAmount)
  if (allocated === null || annual === null) return null
  const remainingCents = toCents(annual) - toCents(allocated)
  return {
    annual,
    allocated,
    remaining: fromCents(remainingCents),
    status: remainingCents === 0 ? 'complete' : remainingCents > 0 ? 'under' : 'over',
  }
}

/**
 * Scales a monthly pattern to a new annual amount, preserving the relative weight of each month.
 * The cent remainders go to the months with the largest fractional share (earliest on ties), so the
 * result always adds up to the annual amount. Returns null when the pattern carries no weight.
 */
export function scaleMonthlyPattern(weights, annualAmount) {
  const normalizedWeights = normalizeMonthlyAmounts(weights)
  const annual = normalizeNonNegativeMoneyOrNull(annualAmount)
  if (!normalizedWeights || annual === null) return null
  const weightCents = CALENDAR_MONTH_IDS.map((month) => BigInt(toCents(normalizedWeights[month])))
  const totalWeight = weightCents.reduce((total, value) => total + value, 0n)
  if (totalWeight === 0n) return null
  const annualCents = BigInt(toCents(annual))
  const floors = weightCents.map((weight) => (annualCents * weight) / totalWeight)
  const remainders = weightCents.map((weight, index) => (annualCents * weight) % totalWeight)
  let missing = Number(annualCents - floors.reduce((total, value) => total + value, 0n))
  const order = CALENDAR_MONTH_IDS.map((_, index) => index).sort(
    (left, right) =>
      Number(remainders[right] - remainders[left]) || left - right,
  )
  const cents = floors.map(Number)
  for (const index of order) {
    if (missing <= 0) break
    cents[index] += 1
    missing -= 1
  }
  return Object.fromEntries(CALENDAR_MONTH_IDS.map((month, index) => [month, fromCents(cents[index])]))
}
