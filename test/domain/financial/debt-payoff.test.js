import { describe, expect, it } from 'vitest'
import {
  calculateDebtPayoffImpact,
  calculateStrategyDebtPayoff,
  highestInterestModeledDebt,
} from '../../../src/domain/financial/debt-payoff.js'

function mortgage(id, annualInterestRate, balance = 146_230) {
  return {
    id,
    balance,
    detail: {
      mortgage: {
        originalPrincipal: 200_000,
        annualInterestRate,
        monthlyPayment: 812,
        startDate: '2020-01-01',
        termMonths: 360,
        amortizationType: 'french',
        fixedRate: true,
      },
    },
  }
}

describe('debt payoff projections', () => {
  it('uses the French mortgage model for an accelerated payoff projection', () => {
    const result = calculateDebtPayoffImpact({
      liability: mortgage('home', 2.41),
      extraMonthlyPayment: 200,
      asOfDate: '2026-10-28',
    })

    expect(result.modelType).toBe('mortgage')
    expect(result.startDate).toBe('2020-01-01')
    expect(result.currentDate).toBe('2026-10-28')
    expect(result.historySchedule[0].date).toBe('2020-02-01')
    expect(result.historySchedule.at(-1).date < result.currentDate).toBe(true)
    expect(result.schedule[0].date).toBe('2026-11-01')
    expect(result.progress).toBeCloseTo(0.26885, 5)
    expect(result.accelerated.remainingPayments).toBeLessThan(result.remainingPayments)
    expect(result.accelerated.interestSaved).toBeGreaterThan(0)
  })

  it('returns null when the liability has no supported detail model', () => {
    expect(
      calculateDebtPayoffImpact({
        liability: { id: 'loan', balance: 10_000 },
        extraMonthlyPayment: 200,
      }),
    ).toBeNull()
  })

  it('selects the modeled debt with the highest annual interest rate', () => {
    expect(
      highestInterestModeledDebt([
        mortgage('lower', 1.9),
        { id: 'unmodeled', balance: 3_000 },
        mortgage('higher', 4.25),
      ]).id,
    ).toBe('higher')
  })
})

describe('Your Strategy debt payoff', () => {
  const car = {
    ...mortgage('car', 6, 9_000),
    categoryId: 'car_loan',
    detail: {
      mortgage: {
        originalPrincipal: 20_000,
        annualInterestRate: 6,
        monthlyPayment: 400,
        startDate: '2024-01-01',
        termMonths: 60,
        amortizationType: 'french',
        fixedRate: true,
      },
    },
  }
  const home = mortgage('home', 2.4, 60_000)
  const payoff = (extra) =>
    calculateStrategyDebtPayoff({
      debts: [home, car],
      extraMonthlyPayment: extra,
      asOfDate: '2026-10-28',
    })

  it('repays the highest interest debt first and moves on to the next', () => {
    const result = payoff(500)
    expect(result.order).toEqual(['car', 'home'])
    expect(result.debts.car.accelerated.remainingPayments).toBeLessThan(
      result.debts.car.remainingPayments,
    )
    expect(result.debts.home.accelerated.remainingPayments).toBeLessThan(
      result.debts.home.remainingPayments,
    )
    // The extra payment is for the car first, so the car is repaid before the mortgage.
    expect(result.debts.car.accelerated.payoffDate < result.debts.home.accelerated.payoffDate).toBe(
      true,
    )
  })

  it('reports when every debt is repaid and what that saves', () => {
    const result = payoff(500)
    expect(result.allPaidDate).toBe(result.debts.home.accelerated.payoffDate)
    expect(result.allPaidMonth).toBe(result.debts.home.accelerated.remainingPayments)
    expect(result.monthsEarlier).toBeGreaterThan(0)
    expect(result.interestSaved).toBeGreaterThan(0)
  })

  it('matches the regular schedules when there is no extra payment', () => {
    const result = payoff(0)
    expect(result.monthsEarlier).toBe(0)
    expect(result.interestSaved).toBe(0)
    expect(result.debts.car.accelerated.payoffDate).toBe(result.debts.car.payoffDate)
  })

  it('dates the plan with the dates of the regular schedule', () => {
    const { debts } = payoff(500)
    expect(debts.car.accelerated.schedule[0].date).toBe(debts.car.schedule[0].date)
  })

  it('knows how much is still owed after a number of months', () => {
    const result = payoff(0)
    expect(result.remainingBalanceAt(0)).toBe(69_000)
    expect(result.remainingBalanceAt(12)).toBeLessThan(69_000 - 12 * 400)
    expect(result.remainingBalanceAt(2_000)).toBe(0)
  })

  it('adds all the debts into one chart', () => {
    const { combined, debts, allPaidDate } = payoff(500)
    expect(combined.startingBalance).toBe(69_000)
    expect(combined.normalSchedule[0].remainingBalance).toBeCloseTo(
      debts.car.schedule[0].remainingBalance + debts.home.schedule[0].remainingBalance,
      2,
    )
    // The regular line ends with the longest debt; the strategy line ends when all are repaid.
    expect(combined.normalSchedule.at(-1).remainingBalance).toBe(0)
    expect(combined.normalPayoffDate).toBe(combined.normalSchedule.at(-1).date)
    expect(combined.acceleratedSchedule.at(-1)).toMatchObject({
      date: allPaidDate,
      remainingBalance: 0,
    })
    expect(combined.acceleratedSchedule.length).toBeLessThan(combined.normalSchedule.length)
  })

  it('has nothing to report without debts', () => {
    const result = calculateStrategyDebtPayoff({ extraMonthlyPayment: 500 })
    expect(result).toMatchObject({ order: [], allPaidMonth: null, allPaidDate: null })
  })
})
