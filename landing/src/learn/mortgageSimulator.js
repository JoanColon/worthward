/**
 * UI adapter for the mortgage articles. Schedules, payments and interest come exclusively from the
 * shared engine; this module only chooses inputs and arranges results.
 */
import {
  buildFrenchMortgageScheduleFromBalance,
  calculateFrenchMortgageMonthlyPayment,
  compareFrenchMortgageLumpSumScenarios,
  totalScheduleInterest,
} from '../../../functions/shared/liabilities/mortgage.js'

/** The model has no calendar meaning; a fixed date keeps prerendered results stable. */
const AS_OF_DATE = '2026-01-01'

export const LOAN_FIELDS = [
  {
    key: 'principal',
    label: 'Loan amount',
    min: 50_000,
    max: 1_000_000,
    sliderStep: 1000,
    inputStep: 'any',
    value: 200_000,
    unit: '',
  },
  {
    key: 'annualInterestRate',
    label: 'Annual interest rate',
    min: 0,
    max: 20,
    sliderStep: 0.05,
    inputStep: 'any',
    value: 3.5,
    unit: '%',
  },
  {
    key: 'years',
    label: 'Loan term',
    min: 5,
    max: 40,
    sliderStep: 1,
    inputStep: 1,
    value: 25,
    unit: 'years',
    integer: true,
  },
]

/** The repayment cannot exceed the loan, and must happen before the last year of the term. */
export function earlyRepaymentFields({ principal = 200_000, years = 25 } = {}) {
  return [
    ...LOAN_FIELDS,
    {
      key: 'repaymentAmount',
      label: 'One-off repayment',
      min: 0,
      max: principal,
      sliderStep: 1000,
      inputStep: 'any',
      value: 20_000,
      unit: '',
    },
    {
      key: 'afterYears',
      label: 'Repay after',
      min: 0,
      max: years - 1,
      sliderStep: 1,
      inputStep: 1,
      value: 5,
      unit: 'years',
      integer: true,
    },
  ]
}

export function runAmortization({ principal, annualInterestRate, years }) {
  const termMonths = years * 12
  const monthlyPayment = calculateFrenchMortgageMonthlyPayment({
    principal,
    annualInterestRate,
    termMonths,
  })
  const schedule = buildFrenchMortgageScheduleFromBalance({
    currentBalance: principal,
    annualInterestRate,
    monthlyPayment,
    termMonths,
    asOfDate: AS_OF_DATE,
  })
  const totalInterest = totalScheduleInterest(schedule)
  return {
    termMonths,
    monthlyPayment,
    schedule,
    totalInterest,
    totalPaid: principal + totalInterest,
  }
}

/** First, last and quarter points of a schedule. */
export function selectedPayments(schedule) {
  const last = schedule.length - 1
  const indexes = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.floor(last * share))
  return [...new Set(indexes)].map((index) => schedule[index])
}

export function runEarlyRepayment({
  principal,
  annualInterestRate,
  years,
  repaymentAmount,
  afterYears,
}) {
  const elapsed = afterYears * 12
  const comparison = compareFrenchMortgageLumpSumScenarios({
    principal,
    annualInterestRate,
    termMonths: years * 12,
    repaymentAmount,
    repaymentAfterMonths: elapsed,
    asOfDate: AS_OF_DATE,
  })
  // Built as the engine builds it internally (no `termMonths`), so savings stay consistent.
  const original = buildFrenchMortgageScheduleFromBalance({
    currentBalance: principal,
    annualInterestRate,
    monthlyPayment: comparison.monthlyPayment,
    asOfDate: AS_OF_DATE,
  })
  const remaining = original.slice(elapsed)
  const { reducePayment, shortenTerm, balanceAfterRepayment } = comparison
  const cleared = balanceAfterRepayment === 0
  const shorterPayment = cleared ? 0 : shortenTerm.monthlyPayment

  const scenario = (monthlyPayment, schedule, extra) => ({
    monthlyPayment,
    remainingMonths: schedule.length,
    remainingInterest: totalScheduleInterest(schedule),
    monthsEarlier: Math.max(0, remaining.length - schedule.length),
    finalPayment: schedule.at(-1)?.payment ?? 0,
    ...extra,
  })

  return {
    ...comparison,
    elapsed,
    cleared,
    original: scenario(comparison.monthlyPayment, remaining),
    lower: scenario(reducePayment.monthlyPayment, reducePayment.schedule, {
      interestSaved: reducePayment.interestSaved,
      cashFlowImprovement: reducePayment.monthlyCashFlowImprovement,
    }),
    shorter: scenario(shorterPayment, shortenTerm.schedule, {
      interestSaved: shortenTerm.interestSaved,
      cashFlowImprovement: comparison.monthlyPayment - shorterPayment,
    }),
    balances: balanceSeries(principal, original, comparison, elapsed),
  }
}

/** `[year, balance]` points of the three paths; the repayment shows as a vertical step. */
function balanceSeries(principal, original, comparison, elapsed) {
  const path = (start, schedule, offset) => [
    [offset / 12, start],
    ...schedule.map((row, i) => [(offset + i + 1) / 12, row.remainingBalance]),
  ]
  const before = path(principal, original.slice(0, elapsed), 0)
  const after = (schedule) => [
    ...before,
    ...path(comparison.balanceAfterRepayment, schedule, elapsed),
  ]
  return {
    original: path(principal, original, 0),
    lower: after(comparison.reducePayment.schedule),
    shorter: after(comparison.shortenTerm.schedule),
  }
}
