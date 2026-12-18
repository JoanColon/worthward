/**
 * Portable date utilities for canonical ISO dates, calendar-safe month arithmetic, financial time-zone conversion, and completed-month counting.
 */
/** Reports whether a value is a real calendar date in canonical YYYY-MM-DD form. */
export function isCanonicalDate(value) {
  const date = String(value || '')
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return (
    parsed.getUTCFullYear() === Number(match[1]) &&
    parsed.getUTCMonth() === Number(match[2]) - 1 &&
    parsed.getUTCDate() === Number(match[3])
  )
}

/** Validates and returns a calendar date in YYYY-MM-DD form without a time-zone shift. */
export function requireCanonicalDate(value, label = 'date') {
  const date = String(value || '')
  if (!isCanonicalDate(date)) throw new RangeError(`A valid ${label} is required`)
  return date
}

/** Adds whole calendar months and clamps the day to the last valid day of the target month. */
export function addCalendarMonthsClamped(value, months) {
  const date = requireCanonicalDate(value)
  const offset = Number(months)
  if (!Number.isInteger(offset)) throw new RangeError('A valid month offset is required')
  const [year, month, day] = date.split('-').map(Number)
  const targetMonth = month - 1 + offset
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

/** Converts an instant into YYYY-MM-DD in the requested financial time zone. */
export function dateInFinancialTimeZone(value = new Date(), timeZone = 'Europe/Madrid') {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) throw new RangeError('A valid date is required')
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    })
      .formatToParts(date)
      .map(({ type, value: part }) => [type, part]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** First instant (epoch milliseconds) of a calendar date in the financial time zone. */
export function startOfFinancialDayMillis(value, timeZone = 'Europe/Madrid') {
  const date = requireCanonicalDate(value)
  const utc = Date.parse(`${date}T00:00:00Z`)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone,
    })
      .formatToParts(new Date(utc))
      .map(({ type, value: part }) => [type, Number(part)]),
  )
  const wallClockAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return utc - (wallClockAsUtc - utc)
}

/**
 * Counts the whole calendar months completed between two canonical dates. A month is completed on
 * the date `addCalendarMonthsClamped` gives for it, so 31 January completes its first month on the
 * last day of February.
 */
export function completedCalendarMonths(startDate, endDate) {
  const canonicalStart = requireCanonicalDate(startDate, 'start date')
  const canonicalEnd = requireCanonicalDate(endDate, 'end date')
  const [startYear, startMonth] = canonicalStart.split('-').map(Number)
  const [endYear, endMonth] = canonicalEnd.split('-').map(Number)
  const months = (endYear - startYear) * 12 + (endMonth - startMonth)
  return addCalendarMonthsClamped(canonicalStart, months) > canonicalEnd ? months - 1 : months
}
