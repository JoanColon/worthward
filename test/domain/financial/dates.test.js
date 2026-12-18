import { describe, expect, it } from 'vitest'
import {
  addCalendarMonthsClamped,
  completedCalendarMonths,
  isCanonicalDate,
  requireCanonicalDate,
} from '../../../functions/shared/core/dates.js'

describe('canonical financial dates', () => {
  it('accepts real canonical dates including leap days', () => {
    expect(isCanonicalDate('2024-02-29')).toBe(true)
    expect(isCanonicalDate('2026-11-28')).toBe(true)
    expect(requireCanonicalDate('2024-02-29')).toBe('2024-02-29')
  })

  it('rejects impossible, non-canonical, and empty dates', () => {
    for (const value of ['2023-02-29', '2026-04-31', '2026-1-01', '', null]) {
      expect(isCanonicalDate(value)).toBe(false)
      expect(() => requireCanonicalDate(value)).toThrow('A valid date is required')
    }
  })

  it('clamps calendar month arithmetic without a time-zone shift', () => {
    expect(addCalendarMonthsClamped('2024-01-31', 1)).toBe('2024-02-29')
    expect(addCalendarMonthsClamped('2023-01-31', 1)).toBe('2023-02-28')
  })

  it('counts completed calendar months with the same clamping as month arithmetic', () => {
    expect(completedCalendarMonths('2026-03-15', '2026-03-15')).toBe(0)
    expect(completedCalendarMonths('2026-03-15', '2026-04-14')).toBe(0)
    expect(completedCalendarMonths('2026-03-15', '2026-04-15')).toBe(1)
    expect(completedCalendarMonths('2020-04-01', '2026-11-01')).toBe(79)
    // 31 January completes its first month on the last day of February, as addCalendarMonthsClamped.
    expect(completedCalendarMonths('2023-01-31', '2023-02-27')).toBe(0)
    expect(completedCalendarMonths('2023-01-31', '2023-02-28')).toBe(1)
    expect(completedCalendarMonths('2024-01-31', '2024-02-29')).toBe(1)
  })
})
