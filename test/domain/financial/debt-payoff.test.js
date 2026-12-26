import { describe, expect, it } from 'vitest'
import {
  calculateDebtPayoffImpact,
  calculateStrategyDebtPayoff,
  highestInterestModeledDebt,
  regularPayoffMonths,
} from '../../../src/domain/financial/debt-payoff.js'
import { strategyDebtInput } from '../../../src/domain/financial/calculation-context.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'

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
  const asOfDate = '2026-10-28'
  // Everything saved goes to the debts; the installments are paid by their own expenses.
  const payoff = (extra, { debts = [car, home], costOfLife = 1_212, months } = {}) =>
    calculateStrategyDebtPayoff({
      debts,
      asOfDate,
      projection: projectStrategy({
        opening: {
          ordinaryIncome: 1_212 + extra,
          costOfLife,
          debts: debts.map((debt) => ({
            ...strategyDebtInput(debt, asOfDate),
            linkedPayment: debt.detail.mortgage.monthlyPayment,
          })),
        },
        scenario: {
          allocation: { cash: 0, invest: 0, debt: 100 },
          freedDebtPayments: 'spend',
          horizonYears: Math.ceil((months ?? regularPayoffMonths(debts, asOfDate)) / 12),
        },
        assumptions: resolveStrategyAssumptions({ scenario: { inflationAnnualPercent: 0 } }),
      }),
    })

  it('repays the highest interest debt first and moves on to the next', () => {
    const { order, debts } = payoff(500)
    expect(order).toEqual(['car', 'home'])
    for (const { payoffMonth, regular } of Object.values(debts)) {
      expect(payoffMonth).toBeLessThan(regular.remainingPayments)
    }
    // The extra payment is for the car first, so the car is repaid before the mortgage.
    expect(debts.car.payoffDate < debts.home.payoffDate).toBe(true)
  })

  it('reports when every debt is repaid and what that saves', () => {
    const result = payoff(500)
    expect(result.allPaidDate).toBe(result.debts.home.payoffDate)
    expect(result.allPaidMonth).toBe(result.debts.home.payoffMonth)
    expect(result.monthsEarlier).toBeGreaterThan(0)
    expect(result.interestSaved).toBeGreaterThan(0)
  })

  it('matches the regular schedules when there is no extra payment', () => {
    const result = payoff(0)
    expect(result).toMatchObject({ monthsEarlier: 0, interestSaved: 0 })
    expect(result.debts.car.payoffDate).toBe(result.debts.car.regular.payoffDate)
    expect(result.combined.acceleratedSchedule).toEqual(result.combined.normalSchedule)
  })

  it('adds all the debts into one chart', () => {
    const { combined, debts, allPaidDate } = payoff(500)
    expect(combined.startingBalance).toBe(69_000)
    expect(combined.normalSchedule[0].remainingBalance).toBeCloseTo(
      debts.car.regular.schedule[0].remainingBalance +
        debts.home.regular.schedule[0].remainingBalance,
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

  it('has no payoff date when the plan stops being viable first', () => {
    // Spending above the income from the first month: nothing is ever paid.
    const result = payoff(0, { costOfLife: 1_300 })
    expect(result).toMatchObject({
      allPaidMonth: null,
      allPaidDate: null,
      monthsEarlier: null,
      interestSaved: null,
    })
    expect(result.combined.acceleratedSchedule).toEqual([])
    expect(result.debts.car.payoffDate).toBeNull()
  })

  it('has nothing to report without debts', () => {
    expect(payoff(500, { debts: [] })).toMatchObject({
      order: [],
      allPaidMonth: null,
      allPaidDate: null,
      combined: { normalSchedule: [], startingBalance: 0 },
    })
    expect(regularPayoffMonths([])).toBe(0)
  })
})
