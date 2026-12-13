/**
 * Estimates the stored size of a materialized financial year, using Firestore's storage rule
 * (field name + value; string = UTF-8 bytes + 1; number = 8; map and array = sum of their entries),
 * and projects it to the end of the calendar year. The yearly document holds up to twelve months of
 * snapshots, so its size grows with every month that closes; the projection keeps today's month size
 * for the months that are still to come.
 */

/** Projected size above which an operation that makes the year bigger is refused (Firestore limit: 1 MiB). */
export const FINANCIAL_YEAR_PROJECTED_LIMIT_BYTES = 900 * 1024

const TIMESTAMP_BYTES = 8

/** Returns the stored size, in bytes, of a Firestore value. */
export function firestoreValueBytes(value) {
  if (value === null || value === undefined) return 1
  if (typeof value === 'number') return 8
  if (typeof value === 'boolean') return 1
  if (typeof value === 'string') return utf8Length(value) + 1
  if (Array.isArray(value)) return value.reduce((sum, entry) => sum + firestoreValueBytes(entry), 0)
  if (typeof value === 'object' && Object.getPrototypeOf(value) !== Object.prototype) {
    return TIMESTAMP_BYTES
  }
  return Object.entries(value).reduce(
    (sum, [key, entry]) => sum + utf8Length(key) + 1 + firestoreValueBytes(entry),
    0,
  )
}

/** Projects a financial year document to a full calendar year, from the size of the given open month. */
export function projectedFinancialYearBytes(financialYear, month) {
  const current = financialYear?.months?.[month]
  const remainingMonths = Math.max(0, 12 - Number(month))
  return (
    firestoreValueBytes(financialYear || {}) +
    (current ? remainingMonths * firestoreValueBytes(current) : 0)
  )
}

/**
 * Reports whether a write must be refused: the resulting year is projected above the limit and the
 * operation made it bigger. An operation that keeps or reduces the projection is never refused, so
 * deleting, archiving, correcting, closing or reconciling always remains possible.
 */
export function financialYearGrowthExceedsLimit(
  before,
  after,
  month,
  limit = FINANCIAL_YEAR_PROJECTED_LIMIT_BYTES,
) {
  const projectedAfter = projectedFinancialYearBytes(after, month)
  return projectedAfter > limit && projectedAfter > projectedFinancialYearBytes(before, month)
}

function utf8Length(text) {
  let bytes = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      index += 1
    } else bytes += 3
  }
  return bytes
}
