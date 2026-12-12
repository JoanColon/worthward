import { describe, expect, it } from 'vitest'
import {
  buildAnnualExpenseSchedule,
  calculateAnnualExpenseScheduleAmount,
  calculateAnnualExpenseAmount,
  buildMonthlyExpenseSchedule,
  describeExpenseQuickEstimate,
  distributeAnnualExpenseSchedule,
  normalizeExpenseClassification,
  normalizeExpenseEstimateModel,
  EXPENSE_FREQUENCIES,
  updateMonthlyExpenseSchedule,
} from '../../../functions/shared/expenses/calculations.js'

describe('expense calculations', () => {
  it('distributes annual quick estimates in cents without changing their total', () => {
    const schedule = distributeAnnualExpenseSchedule(100)
    expect(schedule).toMatchObject({ january: 8.34, april: 8.34, may: 8.33, december: 8.33 })
    expect(calculateAnnualExpenseScheduleAmount(schedule)).toBe(100)
  })

  it('supports annual spread and one-month quick distributions', () => {
    expect(buildAnnualExpenseSchedule(1200, 'spread')).toEqual(
      buildMonthlyExpenseSchedule({ amount: 100, frequency: 'monthly' }),
    )
    expect(buildAnnualExpenseSchedule(1200, 'march')).toMatchObject({
      january: 0,
      march: 1200,
      december: 0,
    })
  })

  it('describes quick schedules without rewriting custom or one-month calendars', () => {
    const march = {
      estimate: { amount: 1200, frequency: 'yearly', startMonth: 'march' },
      monthlyAmounts: buildAnnualExpenseSchedule(1200, 'march'),
    }
    expect(describeExpenseQuickEstimate(march)).toMatchObject({
      unit: 'yearly',
      amount: 1200,
      distribution: 'march',
      custom: false,
    })
    expect(describeExpenseQuickEstimate(march, 'monthly')).toMatchObject({
      unit: 'monthly',
      amount: 100,
      distribution: 'march',
    })
    const custom = {
      estimate: { amount: 1200, frequency: 'irregular' },
      monthlyAmounts: { ...buildAnnualExpenseSchedule(1200, 'spread'), december: 200 },
    }
    expect(describeExpenseQuickEstimate(custom)).toMatchObject({ custom: true })
  })

  it('exposes only the supported expense frequencies', () => {
    expect(EXPENSE_FREQUENCIES).toEqual([
      'monthly',
      'every_two_months',
      'quarterly',
      'yearly',
      'irregular',
    ])
  })

  it.each([
    ['monthly', 100, 1200],
    ['every_two_months', 100, 600],
    ['quarterly', 300, 1200],
    ['yearly', 600, 600],
    ['irregular', 600, 600],
  ])('normalizes %s estimates to an annual value', (frequency, amount, expected) => {
    expect(calculateAnnualExpenseAmount({ amount, frequency })).toBe(expected)
  })

  it('generates an editable Jan-Dec schedule from the estimate', () => {
    expect(buildMonthlyExpenseSchedule({ amount: 300, frequency: 'quarterly' })).toEqual({
      january: 300,
      february: 0,
      march: 0,
      april: 300,
      may: 0,
      june: 0,
      july: 300,
      august: 0,
      september: 0,
      october: 300,
      november: 0,
      december: 0,
    })
  })

  it('places a yearly expense in its selected payment month', () => {
    expect(
      buildMonthlyExpenseSchedule({ amount: 600, frequency: 'yearly', startMonth: 'september' }),
    ).toEqual({
      january: 0,
      february: 0,
      march: 0,
      april: 0,
      may: 0,
      june: 0,
      july: 0,
      august: 0,
      september: 600,
      october: 0,
      november: 0,
      december: 0,
    })
  })

  it('populates recurring payments from the selected starting month', () => {
    const everyTwoMonths = buildMonthlyExpenseSchedule({
      amount: 100,
      frequency: 'every_two_months',
      startMonth: 'february',
    })
    const quarterly = buildMonthlyExpenseSchedule({
      amount: 300,
      frequency: 'quarterly',
      startMonth: 'april',
    })

    expect(Object.entries(everyTwoMonths).filter(([, value]) => value > 0)).toEqual([
      ['february', 100],
      ['april', 100],
      ['june', 100],
      ['august', 100],
      ['october', 100],
      ['december', 100],
    ])
    // The start month anchors the recurring cycle; it does not drop the payments before it.
    expect(Object.entries(quarterly).filter(([, value]) => value > 0)).toEqual([
      ['january', 300],
      ['april', 300],
      ['july', 300],
      ['october', 300],
    ])
  })

  it('leaves an irregular schedule empty for manual allocation', () => {
    const schedule = buildMonthlyExpenseSchedule({ amount: 900, frequency: 'irregular' })

    expect(Object.values(schedule)).toEqual(Array(12).fill(0))
  })

  it('uses the twelve editable month values for the annual total', () => {
    const months = buildMonthlyExpenseSchedule({ amount: 100, frequency: 'monthly' })
    months.april = 250

    expect(calculateAnnualExpenseScheduleAmount(months)).toBe(1350)
  })

  it('updates baseline months without losing manual monthly exceptions', () => {
    const monthlyAmounts = buildMonthlyExpenseSchedule({ amount: 500, frequency: 'monthly' })
    monthlyAmounts.august = 800

    const updated = updateMonthlyExpenseSchedule(
      monthlyAmounts,
      { amount: 500, frequency: 'monthly' },
      { amount: 550, frequency: 'monthly' },
    )

    expect(updated.july).toBe(550)
    expect(updated.august).toBe(800)
    expect(updated.september).toBe(550)
  })

  it('redistributes an annual spread when the caller supplies the spread baseline', () => {
    const spreadBaseline = (estimate) => buildAnnualExpenseSchedule(estimate.amount, 'spread')

    const updated = updateMonthlyExpenseSchedule(
      buildAnnualExpenseSchedule(2400, 'spread'),
      { amount: 2400, frequency: 'yearly' },
      { amount: 3000, frequency: 'yearly' },
      spreadBaseline,
    )

    expect(updated).toEqual(buildAnnualExpenseSchedule(3000, 'spread'))
  })

  it('preserves exceptions when the baseline frequency changes', () => {
    const monthlyAmounts = buildMonthlyExpenseSchedule({ amount: 300, frequency: 'quarterly' })
    monthlyAmounts.february = 75

    const updated = updateMonthlyExpenseSchedule(
      monthlyAmounts,
      { amount: 300, frequency: 'quarterly' },
      { amount: 100, frequency: 'monthly' },
    )

    expect(updated.january).toBe(100)
    expect(updated.february).toBe(75)
    expect(updated.march).toBe(100)
  })

  it.each([
    { amount: -1, frequency: 'monthly' },
    { amount: Number.NaN, frequency: 'monthly' },
    { amount: 100, frequency: 'daily' },
    { amount: 100, frequency: 'yearly', startMonth: 'not-a-month' },
  ])('rejects invalid estimates %#', (estimate) => {
    expect(normalizeExpenseEstimateModel(estimate)).toBeNull()
    expect(calculateAnnualExpenseAmount(estimate)).toBeNull()
  })

  it('allows necessity to remain unclassified', () => {
    expect(
      normalizeExpenseClassification({
        variability: 'variable',
        recurrence: 'recurring',
        necessity: null,
      }),
    ).toEqual({ variability: 'variable', recurrence: 'recurring', necessity: null })
  })

  it('rejects invalid behavior attributes', () => {
    expect(
      normalizeExpenseClassification({
        variability: 'sometimes',
        recurrence: 'recurring',
        necessity: 'essential',
      }),
    ).toBeNull()
  })

  it('keeps the existing calendar when an amount becomes irregular and regenerates it on leaving', () => {
    const monthly = { amount: 100, frequency: 'monthly' }
    const irregular = { amount: 1200, frequency: 'irregular' }
    const calendar = buildMonthlyExpenseSchedule(monthly)
    expect(updateMonthlyExpenseSchedule(calendar, monthly, irregular)).toEqual(calendar)
    const edited = { ...calendar, march: 400 }
    // Changing the annual target never touches manual amounts.
    expect(updateMonthlyExpenseSchedule(edited, irregular, { ...irregular, amount: 2000 })).toEqual(
      edited,
    )
    // Returning to an automatic frequency drops the overrides.
    expect(updateMonthlyExpenseSchedule(edited, irregular, monthly)).toEqual(calendar)
  })
})
