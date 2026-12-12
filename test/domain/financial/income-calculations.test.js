import { describe, expect, it } from 'vitest'
import {
  calculateAnnualIncomeAmount,
  calculateIncomeAmountForMonth,
  calculateIncomeBreakdown,
  calculateIncomeMonthlySchedule,
  buildMonthlyRentCalculation,
  describeAnnualIncomeDistribution,
  describeRentalIncome,
  detectMonthlyPaymentPattern,
  linkedDividendCalculation,
  normalizeDisposableIncomePercent,
  normalizeIncomeCalculationModel,
  splitIncomeByDisposablePercentage,
  summarizeIncomeAllocation,
} from '../../../functions/shared/income/calculations.js'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'

describe('income calculations', () => {
  it('uses an annual salary as its annual value and derives both monthly concepts', () => {
    const calculation = { mode: 'annual_salary', annualAmount: 42000, paymentsPerYear: 14 }

    expect(calculateAnnualIncomeAmount(calculation)).toBe(42000)
    expect(calculateIncomeBreakdown(calculation)).toEqual({
      annualValue: 42000,
      perPayment: 3000,
      monthlyAverage: 3500,
    })
  })

  it('calculates twelve monthly payments plus extras assigned to specific months', () => {
    const calculation = {
      mode: 'monthly_schedule',
      monthlyAmount: 3000,
      extrasByMonth: { june: 2500, december: 2500 },
    }

    expect(calculateAnnualIncomeAmount(calculation)).toBe(41000)
    expect(calculateIncomeBreakdown(calculation).monthlyAverage).toBe(3416.67)
  })

  it.each([
    ['monthly', 100, 1200],
    ['quarterly', 100, 400],
    ['yearly', 100, 100],
  ])('normalizes %s recurring income', (frequency, amount, expected) => {
    expect(calculateAnnualIncomeAmount({ mode: 'recurring', amount, frequency })).toBe(expected)
  })

  it('counts one-time income once', () => {
    expect(calculateAnnualIncomeAmount({ mode: 'one_time', amount: 1234.56 })).toBe(1234.56)
  })

  it.each([
    { mode: 'annual_salary', annualAmount: 42000, paymentsPerYear: 0 },
    {
      mode: 'monthly_schedule',
      monthlyAmount: 3000,
      extrasByMonth: { someday: 3000 },
    },
    { mode: 'monthly_schedule', monthlyAmount: 3000, extrasByMonth: { june: -1 } },
    { mode: 'recurring', amount: 100, frequency: 'daily' },
    { mode: 'one_time', amount: -1 },
    { mode: 'unknown', amount: 100 },
  ])('rejects invalid calculation %#', (calculation) => {
    expect(normalizeIncomeCalculationModel(calculation)).toBeNull()
    expect(calculateAnnualIncomeAmount(calculation)).toBeNull()
  })

  it('normalizes an available-income percentage between zero and one hundred', () => {
    expect(normalizeDisposableIncomePercent('72.3456')).toBe(72.346)
    expect(normalizeDisposableIncomePercent(101)).toBeNull()
    expect(normalizeDisposableIncomePercent(undefined, 100)).toBe(100)
  })
})

describe('income temporal distribution', () => {
  const sum = (schedule) => Object.values(schedule).reduce((total, value) => total + value, 0)

  it('keeps legacy recurring incomes spread evenly over twelve months', () => {
    const quarterly = { mode: 'recurring', amount: 1200, frequency: 'quarterly' }
    expect(calculateIncomeMonthlySchedule(quarterly)).toEqual(
      Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 400])),
    )
    const yearly = { mode: 'recurring', amount: 100, frequency: 'yearly' }
    expect(sum(calculateIncomeMonthlySchedule(yearly))).toBeCloseTo(100, 2)
  })

  it('pays a quarterly income on its real cycle when asked', () => {
    const calculation = {
      mode: 'recurring',
      amount: 1200,
      frequency: 'quarterly',
      distribution: 'frequency',
      startMonth: 'december',
    }
    const schedule = calculateIncomeMonthlySchedule(calculation)
    expect(CALENDAR_MONTH_IDS.filter((month) => schedule[month] === 1200)).toEqual([
      'march',
      'june',
      'september',
      'december',
    ])
    expect(calculateAnnualIncomeAmount(calculation)).toBe(4800)
  })

  it('places a yearly income in one month and rejects incompatible combinations', () => {
    const calculation = {
      mode: 'recurring',
      amount: 900,
      frequency: 'yearly',
      distribution: 'june',
    }
    expect(calculateIncomeAmountForMonth(calculation, 5)).toBe(900)
    expect(calculateIncomeAmountForMonth(calculation, 0)).toBe(0)
    expect(normalizeIncomeCalculationModel({ ...calculation, frequency: 'monthly' })).toBeNull()
    expect(
      normalizeIncomeCalculationModel({ ...calculation, distribution: 'frequency' }),
    ).toBeNull()
  })

  it('scales an irregular pattern to the annual amount and reports allocation', () => {
    const weights = Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
    Object.assign(weights, { march: 240, june: 960, september: 480, december: 720 })
    const calculation = {
      mode: 'recurring',
      amount: 3000,
      frequency: 'yearly',
      distribution: 'irregular',
      monthlyWeights: weights,
    }
    const schedule = calculateIncomeMonthlySchedule(calculation)
    expect([schedule.march, schedule.june, schedule.september, schedule.december]).toEqual([
      300, 1200, 600, 900,
    ])
    expect(summarizeIncomeAllocation(calculation)).toMatchObject({
      status: 'under',
      remaining: 600,
    })
    expect(summarizeIncomeAllocation({ ...calculation, amount: 2400 })).toMatchObject({
      status: 'complete',
    })
  })

  it('keeps an irregular pattern when the imported amount drops to zero and recovers', () => {
    const weights = Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
    Object.assign(weights, { march: 100, june: 300 })
    const income = {
      calculation: {
        mode: 'recurring',
        amount: 400,
        frequency: 'yearly',
        distribution: 'irregular',
        monthlyWeights: weights,
      },
    }
    const zero = linkedDividendCalculation(income, 0)
    expect(sum(calculateIncomeMonthlySchedule(zero))).toBe(0)
    const recovered = linkedDividendCalculation({ calculation: zero }, 800)
    expect(calculateIncomeMonthlySchedule(recovered)).toMatchObject({ march: 200, june: 600 })
  })

  it('does not add distribution fields to a legacy linked dividend', () => {
    expect(
      linkedDividendCalculation(
        { calculation: { mode: 'recurring', amount: 1, frequency: 'yearly' } },
        50,
      ),
    ).toEqual({ mode: 'recurring', amount: 50, frequency: 'yearly' })
  })
})

describe('dividend reinvestment split', () => {
  it.each([0, 35, 100])('adds back to the annual dividend at %i% reinvestment', (reinvested) => {
    const schedule = calculateIncomeMonthlySchedule({
      mode: 'recurring',
      amount: 1000.01,
      frequency: 'yearly',
      distribution: 'spread',
    })
    const split = splitIncomeByDisposablePercentage(schedule, 100 - reinvested)
    const total = (values) =>
      Math.round(Object.values(values).reduce((sum, value) => sum + value * 100, 0))
    expect(total(split.disposable) + total(split.reinvested)).toBe(100001)
  })
})

describe('salary methods', () => {
  const total = (schedule) =>
    Math.round(Object.values(schedule).reduce((sum, v) => sum + v * 100, 0))

  it('spreads an annual net salary to the cent over twelve months', () => {
    const schedule = calculateIncomeMonthlySchedule({
      mode: 'annual_salary',
      annualAmount: 30000.01,
      paymentsPerYear: 12,
    })
    expect(total(schedule)).toBe(3000001)
    expect(schedule.january).toBe(2500.01)
    expect(schedule.february).toBe(2500)
  })

  it('pays a monthly salary without extras evenly', () => {
    const calculation = { mode: 'monthly_schedule', monthlyAmount: 2400, extrasByMonth: {} }
    expect(calculateAnnualIncomeAmount(calculation)).toBe(28800)
    expect(new Set(Object.values(calculateIncomeMonthlySchedule(calculation)))).toEqual(
      new Set([2400]),
    )
  })

  it('keeps extra payments of different amounts independent from the base salary', () => {
    const extras = { june: 1800, december: 2400 }
    const first = { mode: 'monthly_schedule', monthlyAmount: 2400, extrasByMonth: extras }
    const second = { ...first, monthlyAmount: 2500 }
    expect(calculateAnnualIncomeAmount(first)).toBe(12 * 2400 + 1800 + 2400)
    expect(calculateIncomeMonthlySchedule(first)).toMatchObject({ june: 4200, december: 4800 })
    expect(calculateIncomeMonthlySchedule(second)).toMatchObject({ june: 4300, december: 4900 })
    expect(normalizeIncomeCalculationModel(second).extrasByMonth).toEqual(extras)
  })

  it('drops an extra payment that is zero and rejects a selected month without amount', () => {
    expect(
      normalizeIncomeCalculationModel({
        mode: 'monthly_schedule',
        monthlyAmount: 100,
        extrasByMonth: { june: 0 },
      }).extrasByMonth,
    ).toEqual({})
    expect(
      normalizeIncomeCalculationModel({
        mode: 'monthly_schedule',
        monthlyAmount: 100,
        extrasByMonth: { june: '' },
      }),
    ).toBeNull()
  })

  it('represents an irregular salary as a yearly irregular distribution that must be complete', () => {
    const calculation = {
      mode: 'recurring',
      amount: 12000,
      frequency: 'yearly',
      distribution: 'irregular',
      monthlyWeights: {
        ...Object.fromEntries(CALENDAR_MONTH_IDS.map((m) => [m, 0])),
        may: 7000,
        june: 4000,
      },
    }
    expect(summarizeIncomeAllocation(calculation)).toMatchObject({
      status: 'under',
      remaining: 1000,
    })
    expect(calculateIncomeMonthlySchedule(calculation)).toMatchObject({
      may: 7636.36,
      june: 4363.64,
    })
  })
})

describe('describeAnnualIncomeDistribution', () => {
  const describeSchedule = (calculation) => {
    const described = describeAnnualIncomeDistribution(calculation)
    return calculateIncomeMonthlySchedule({
      mode: 'recurring',
      amount: described.annualAmount,
      frequency: 'yearly',
      distribution: described.distribution,
      ...(described.monthlyWeights ? { monthlyWeights: described.monthlyWeights } : {}),
    })
  }

  it.each([
    ['a monthly recurring income', { mode: 'recurring', amount: 100.01, frequency: 'monthly' }],
    [
      'a quarterly income paid on each cycle',
      {
        mode: 'recurring',
        amount: 300,
        frequency: 'quarterly',
        distribution: 'frequency',
        startMonth: 'february',
      },
    ],
    [
      'a quarterly income spread evenly',
      { mode: 'recurring', amount: 1200, frequency: 'quarterly', distribution: 'spread' },
    ],
    [
      'a yearly income in one month',
      { mode: 'recurring', amount: 900, frequency: 'yearly', distribution: 'march' },
    ],
    ['a one-time income', { mode: 'one_time', amount: 500, month: 'july' }],
    [
      'a monthly salary with extras',
      { mode: 'monthly_schedule', monthlyAmount: 100, extrasByMonth: { june: 50 } },
    ],
    ['an annual salary', { mode: 'annual_salary', annualAmount: 10000.01, paymentsPerYear: 14 }],
  ])('keeps the monthly figures of %s', (_name, calculation) => {
    expect(describeSchedule(calculation)).toEqual(calculateIncomeMonthlySchedule(calculation))
  })

  it('classifies even schedules as spread and the rest by their shape', () => {
    expect(
      describeAnnualIncomeDistribution({ mode: 'recurring', amount: 100, frequency: 'monthly' }),
    ).toEqual({ annualAmount: 1200, distribution: 'spread' })
    expect(
      describeAnnualIncomeDistribution({ mode: 'one_time', amount: 500, month: 'july' }),
    ).toEqual({ annualAmount: 500, distribution: 'july' })
    expect(
      describeAnnualIncomeDistribution({
        mode: 'recurring',
        amount: 300,
        frequency: 'quarterly',
        distribution: 'frequency',
      }).distribution,
    ).toBe('irregular')
    expect(
      describeAnnualIncomeDistribution({ mode: 'recurring', amount: -1, frequency: 'monthly' }),
    ).toBeNull()
  })
})

describe('rental income', () => {
  const cents = (schedule) =>
    Math.round(Object.values(schedule).reduce((sum, v) => sum + v * 100, 0))
  const schedule = (calculation) => calculateIncomeMonthlySchedule(calculation)

  it('pays a monthly rent over all twelve months as a plain monthly income', () => {
    const calculation = buildMonthlyRentCalculation(600.01, [...CALENDAR_MONTH_IDS])
    expect(calculation).toEqual({ mode: 'recurring', amount: 600.01, frequency: 'monthly' })
    expect(cents(schedule(calculation))).toBe(720012)
  })

  it('pays the rent only in the selected months and leaves the others at zero', () => {
    const months = CALENDAR_MONTH_IDS.slice(0, 10)
    const calculation = buildMonthlyRentCalculation(600, months)
    expect(calculateAnnualIncomeAmount(calculation)).toBe(6000)
    expect(schedule(calculation)).toMatchObject({
      january: 600,
      october: 600,
      november: 0,
      december: 0,
    })
    expect(summarizeIncomeAllocation(calculation).status).toBe('complete')
  })

  it('is exact to the cent and tolerates an empty selection', () => {
    const calculation = buildMonthlyRentCalculation(333.33, ['march', 'april', 'may'])
    expect(calculateAnnualIncomeAmount(calculation)).toBe(999.99)
    expect(cents(schedule(calculation))).toBe(99999)
    expect(calculateAnnualIncomeAmount(buildMonthlyRentCalculation(100, []))).toBe(0)
  })

  it('rejects an invalid monthly amount', () => {
    expect(normalizeIncomeCalculationModel(buildMonthlyRentCalculation('', ['may']))).toBeNull()
  })

  it('detects a same-amount payment pattern only', () => {
    expect(
      detectMonthlyPaymentPattern({
        ...Object.fromEntries(CALENDAR_MONTH_IDS.map((m) => [m, 0])),
        may: 50,
        june: 50,
      }),
    ).toEqual({ monthlyAmount: 50, months: ['may', 'june'] })
    expect(
      detectMonthlyPaymentPattern({
        ...Object.fromEntries(CALENDAR_MONTH_IDS.map((m) => [m, 0])),
        may: 50,
        june: 60,
      }),
    ).toBeNull()
  })

  it.each([
    ['monthly recurring', { mode: 'recurring', amount: 700, frequency: 'monthly' }, 'monthly'],
    [
      'yearly spread',
      { mode: 'recurring', amount: 9000, frequency: 'yearly', distribution: 'spread' },
      'annual',
    ],
    [
      'yearly without distribution',
      { mode: 'recurring', amount: 9000, frequency: 'yearly' },
      'annual',
    ],
    [
      'quarterly on each payment',
      {
        mode: 'recurring',
        amount: 1500,
        frequency: 'quarterly',
        distribution: 'frequency',
        startMonth: 'february',
      },
      'monthly',
    ],
    ['a one-time income', { mode: 'one_time', amount: 800, month: 'august' }, 'monthly'],
    [
      'a rent in selected months',
      buildMonthlyRentCalculation(450, ['june', 'july', 'august']),
      'monthly',
    ],
    [
      'an uneven irregular',
      {
        mode: 'recurring',
        amount: 1000,
        frequency: 'yearly',
        distribution: 'irregular',
        monthlyWeights: {
          ...Object.fromEntries(CALENDAR_MONTH_IDS.map((m) => [m, 0])),
          may: 400,
          june: 600,
        },
      },
      'irregular',
    ],
  ])('reads %s without changing its monthly figures', (_name, calculation, method) => {
    const described = describeRentalIncome(calculation)
    expect(described.method).toBe(method)
    const rebuilt =
      method === 'monthly'
        ? buildMonthlyRentCalculation(described.monthlyAmount, described.months)
        : method === 'annual'
          ? {
              mode: 'recurring',
              amount: described.annualAmount,
              frequency: 'yearly',
              distribution: 'spread',
            }
          : {
              mode: 'recurring',
              amount: described.annualAmount,
              frequency: 'yearly',
              distribution: 'irregular',
              monthlyWeights: described.monthlyWeights,
            }
    expect(schedule(rebuilt)).toEqual(schedule(calculation))
  })

  it('flags an incomplete irregular allocation in both directions and returns null for invalid models', () => {
    const weights = { ...Object.fromEntries(CALENDAR_MONTH_IDS.map((m) => [m, 0])), may: 400 }
    const base = {
      mode: 'recurring',
      frequency: 'yearly',
      distribution: 'irregular',
      monthlyWeights: weights,
    }
    expect(summarizeIncomeAllocation({ ...base, amount: 1000 })).toMatchObject({
      status: 'under',
      remaining: 600,
    })
    expect(summarizeIncomeAllocation({ ...base, amount: 100 })).toMatchObject({
      status: 'over',
      remaining: -300,
    })
    expect(describeRentalIncome({ mode: 'recurring', amount: -5, frequency: 'monthly' })).toBeNull()
  })
})
