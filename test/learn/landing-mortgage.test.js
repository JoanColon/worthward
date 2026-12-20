import { describe, expect, it } from 'vitest'
import {
  compareFrenchMortgageLumpSumScenarios,
  totalScheduleInterest,
} from '../../functions/shared/liabilities/mortgage.js'
import {
  LOAN_FIELDS,
  earlyRepaymentFields,
  runAmortization,
  runEarlyRepayment,
  selectedPayments,
} from '../../landing/src/learn/mortgageSimulator.js'
import {
  buildLineChart,
  buildStackedBars,
  defaultValues,
  formatDuration,
} from '../../landing/src/learn/simulator.js'
import { useSimulatorFields } from '../../landing/src/learn/useSimulatorFields.js'

const loan = (overrides) => ({ ...defaultValues(LOAN_FIELDS), ...overrides })
const early = (overrides) => ({ ...defaultValues(earlyRepaymentFields()), ...overrides })
const size = { width: 320, height: 200 }

describe('public amortization simulator', () => {
  it('reproduces the default example', () => {
    const result = runAmortization(loan())
    expect(result.monthlyPayment).toBe(1001.25)
    expect(result.schedule).toHaveLength(300)
    expect(result.schedule[0]).toMatchObject({ interest: 583.33, principal: 417.92 })
    expect(result.totalPaid).toBeCloseTo(
      result.schedule.reduce((sum, row) => sum + row.payment, 0),
      2,
    )
    expect(selectedPayments(result.schedule).map((row) => row.paymentNumber)).toEqual([
      1, 75, 150, 225, 300,
    ])
  })

  it('works at zero interest and at the limits', () => {
    expect(runAmortization(loan({ annualInterestRate: 0 })).totalInterest).toBe(0)
    for (const principal of [50_000, 1_000_000]) {
      for (const annualInterestRate of [0, 20]) {
        for (const years of [5, 40]) {
          const { schedule } = runAmortization({ principal, annualInterestRate, years })
          expect(schedule.at(-1).remainingBalance).toBe(0)
          const bars = buildStackedBars(schedule, [{ key: 'principal' }, { key: 'interest' }], size)
          expect(bars.paths.map((p) => p.d).join('')).not.toMatch(/NaN|Infinity/)
        }
      }
    }
  })
})

describe('public early repayment simulator', () => {
  it('shows the figures of the shared comparison', () => {
    const result = runEarlyRepayment(early())
    const engine = compareFrenchMortgageLumpSumScenarios({
      principal: 200_000,
      annualInterestRate: 3.5,
      termMonths: 300,
      repaymentAmount: 20_000,
      repaymentAfterMonths: 60,
      asOfDate: '2026-01-01',
    })
    expect(result.lower.monthlyPayment).toBe(engine.reducePayment.monthlyPayment)
    expect(result.lower.interestSaved).toBe(engine.reducePayment.interestSaved)
    expect(result.shorter.interestSaved).toBe(engine.shortenTerm.interestSaved)
    expect(result.shorter.monthsEarlier).toBe(engine.shortenTerm.monthsEarlier)
    expect(result.original.remainingInterest - result.shorter.remainingInterest).toBeCloseTo(
      engine.shortenTerm.interestSaved,
      2,
    )
    expect(result.lower.remainingInterest).toBe(
      totalScheduleInterest(engine.reducePayment.schedule),
    )
    // Rounding leaves a small extra payment; the engine is shown as it is.
    expect(result.lower).toMatchObject({ remainingMonths: 241, finalPayment: 1.66 })
  })

  it('handles no repayment, full repayment and zero interest', () => {
    const none = runEarlyRepayment(early({ repaymentAmount: 0 }))
    expect(none.lower.interestSaved).toBe(0)
    expect(none.shorter.monthsEarlier).toBe(0)

    const full = runEarlyRepayment(early({ repaymentAmount: 200_000 }))
    expect(full.cleared).toBe(true)
    expect([full.lower.monthlyPayment, full.shorter.monthlyPayment]).toEqual([0, 0])

    expect(runEarlyRepayment(early({ annualInterestRate: 0 })).shorter.interestSaved).toBe(0)

    for (const afterYears of [0, 24]) {
      const { balances } = runEarlyRepayment(early({ afterYears }))
      const chart = buildLineChart(
        Object.values(balances).map((points) => ({ points })),
        size,
      )
      expect(chart.paths.map((p) => p.d).join('')).not.toMatch(/NaN|Infinity/)
    }
  })

  it('lowers dependent values when the loan or term shrinks', () => {
    const form = useSimulatorFields(earlyRepaymentFields(), earlyRepaymentFields)
    form.setField('repaymentAmount', '150000')
    form.setField('afterYears', '20')
    form.setField('principal', '100000')
    form.setField('years', '10')
    expect([form.values.repaymentAmount, form.values.afterYears]).toEqual([100_000, 9])
    expect([form.raw.repaymentAmount, form.raw.afterYears]).toEqual([100_000, 9])

    form.setField('afterYears', '12')
    expect(form.errors.afterYears).toBeTruthy()
    form.setField('years', '30')
    expect([form.errors.afterYears, form.values.afterYears]).toEqual([undefined, 12])

    form.reset()
    expect(form.values).toEqual(early())
  })

  it('formats durations', () => {
    expect([0, 11, 12, 202].map(formatDuration)).toEqual(['0 mo', '11 mo', '1 yr', '16 yr 10 mo'])
  })
})
