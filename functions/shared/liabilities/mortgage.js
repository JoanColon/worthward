/**
 * French-mortgage calculation engine. It handles payment steps, forward schedules, payoff comparisons, historical balance anchors, and contractual payment months.
 */
import {
  addCalendarMonthsClamped,
  dateInFinancialTimeZone,
  requireCanonicalDate,
} from '../core/dates.js'
import { roundMoneyOrZero } from '../core/money.js'
import { nominalMonthlyRateFromAnnualPercent } from '../core/rates.js'

const MAX_MORTGAGE_SCHEDULE_MONTHS = 1_200

/**
 * Calculates one French-amortization payment from a known opening balance.
 * Interest is rounded before principal, matching the persisted mortgage contract.
 */
export function calculateFrenchMortgagePaymentStep({
  balance,
  annualInterestRate,
  monthlyPayment,
  extraMonthlyPayment = 0,
  settleResidual = false,
}) {
  const openingBalance = requireNonNegativeNumber(balance, 'mortgage balance')
  const regularPayment = requireNonNegativeNumber(monthlyPayment, 'monthly payment')
  const extraPayment = requireNonNegativeNumber(extraMonthlyPayment, 'extra monthly payment')
  const interest = roundMoneyOrZero(
    openingBalance * nominalMonthlyRateFromAnnualPercent(annualInterestRate),
  )
  const owed = roundMoneyOrZero(openingBalance + interest)
  const scheduledPayment = roundMoneyOrZero(regularPayment + extraPayment)
  // The contractual payment is rounded to cents, so after the last contractual payment a residual of
  // a few cents can remain. The last payment settles it, as long as it is no larger than one
  // regular payment: a bigger shortfall is real debt, not rounding.
  const settles = settleResidual && owed - scheduledPayment <= regularPayment
  const payment = roundMoneyOrZero(Math.min(settles ? owed : scheduledPayment, owed))
  const principal = roundMoneyOrZero(Math.min(openingBalance, payment - interest))
  if (openingBalance > 0 && principal <= 0) {
    throw new RangeError('The monthly payment does not cover the accrued interest')
  }
  return {
    payment,
    interest,
    principal,
    remainingBalance: roundMoneyOrZero(Math.max(0, openingBalance - principal)),
  }
}

/** Calculates the contractual French-mortgage payment for a principal and fixed term. */
export function calculateFrenchMortgageMonthlyPayment({
  principal,
  annualInterestRate,
  termMonths,
}) {
  const amount = requireNonNegativeNumber(principal, 'principal')
  const months = requirePositiveInteger(termMonths, 'term months')
  if (amount === 0) return 0
  const monthlyRate = nominalMonthlyRateFromAnnualPercent(annualInterestRate)
  if (monthlyRate === 0) return roundMoneyOrZero(amount / months)
  return roundMoneyOrZero((amount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months)))
}

/**
 * Builds a forward amortization schedule from a balance known at the projection date.
 * This does not reconstruct historical payments; use calculateMortgageBalanceFromAnchor for that.
 */
export function buildFrenchMortgageScheduleFromBalance({
  currentBalance,
  annualInterestRate,
  monthlyPayment,
  extraMonthlyPayment = 0,
  asOfDate = new Date(),
  startDate = null,
  termMonths = null,
}) {
  let balance = roundMoneyOrZero(requireNonNegativeNumber(currentBalance, 'current balance'))
  const regularPayment = roundMoneyOrZero(
    requireNonNegativeNumber(monthlyPayment, 'monthly payment'),
  )
  const extraPayment = roundMoneyOrZero(
    requireNonNegativeNumber(extraMonthlyPayment, 'extra monthly payment'),
  )
  const projectionDate = canonicalProjectionDate(asOfDate)
  const contractualStartDate = startDate ?
    requireCanonicalDate(startDate, 'mortgage start date') :
    null
  const firstContractualPayment = contractualStartDate ?
    firstPaymentNumberAfter(contractualStartDate, projectionDate) :
    null

  if (balance === 0) return []
  if (regularPayment === 0) throw new RangeError('A positive monthly payment is required')

  const schedule = []
  const firstPaymentIndex = firstContractualPayment ?? 1
  for (let paymentNumber = 1; paymentNumber <= MAX_MORTGAGE_SCHEDULE_MONTHS; paymentNumber += 1) {
    const step = calculateFrenchMortgagePaymentStep({
      balance,
      annualInterestRate,
      monthlyPayment: regularPayment,
      extraMonthlyPayment: extraPayment,
      settleResidual: isFinalContractualPayment(termMonths, firstPaymentIndex + paymentNumber - 1),
    })
    balance = step.remainingBalance
    schedule.push({
      paymentNumber,
      date: contractualStartDate ?
        addCalendarMonthsClamped(
            contractualStartDate,
            firstContractualPayment + paymentNumber - 1,
          ) :
        addCalendarMonthsClamped(projectionDate, paymentNumber),
      ...step,
    })
    if (balance === 0) return schedule
  }
  throw new RangeError('The mortgage cannot be repaid within the supported projection period')
}

/**
 * Compares the contractual payoff path with a path that includes an extra monthly payment.
 * Both paths start from the same known current balance and projection date.
 */
export function compareFrenchMortgagePayoffScenarios({ extraMonthlyPayment = 0, ...mortgage }) {
  const schedule = buildFrenchMortgageScheduleFromBalance(mortgage)
  const acceleratedSchedule = buildFrenchMortgageScheduleFromBalance({
    ...mortgage,
    extraMonthlyPayment,
  })
  const totalRemainingInterest = totalScheduleInterest(schedule)
  const acceleratedInterest = totalScheduleInterest(acceleratedSchedule)
  return {
    monthlyRate: nominalMonthlyRateFromAnnualPercent(mortgage.annualInterestRate),
    monthlyPayment: roundMoneyOrZero(Number(mortgage.monthlyPayment) || 0),
    nextPayment: schedule[0] || null,
    remainingPayments: schedule.length,
    payoffDate: schedule.at(-1)?.date || null,
    totalRemainingInterest,
    schedule,
    accelerated: {
      extraMonthlyPayment: roundMoneyOrZero(Number(extraMonthlyPayment) || 0),
      remainingPayments: acceleratedSchedule.length,
      payoffDate: acceleratedSchedule.at(-1)?.date || null,
      totalRemainingInterest: acceleratedInterest,
      monthsEarlier: Math.max(0, schedule.length - acceleratedSchedule.length),
      interestSaved: roundMoneyOrZero(
        Math.max(0, totalRemainingInterest - acceleratedInterest),
      ),
      schedule: acceleratedSchedule,
    },
  }
}

/**
 * Compares the two common outcomes of a one-off principal repayment: keeping the remaining
 * contractual term with a lower payment, or keeping the payment and shortening the term.
 */
export function compareFrenchMortgageLumpSumScenarios({
  principal,
  annualInterestRate,
  termMonths,
  monthlyPayment: contractualMonthlyPayment,
  repaymentAmount,
  repaymentAfterMonths,
  asOfDate = new Date(),
}) {
  const originalPrincipal = requireNonNegativeNumber(principal, 'principal')
  const contractualMonths = requirePositiveInteger(termMonths, 'term months')
  const lumpSum = requireNonNegativeNumber(repaymentAmount, 'repayment amount')
  const elapsedMonths = requireNonNegativeInteger(repaymentAfterMonths, 'repayment month')
  if (elapsedMonths >= contractualMonths) {
    throw new RangeError('The repayment must happen before the contractual term ends')
  }

  const monthlyPayment = contractualMonthlyPayment == null ?
    calculateFrenchMortgageMonthlyPayment({
      principal: originalPrincipal,
      annualInterestRate,
      termMonths: contractualMonths,
    }) :
    requirePositiveNumber(contractualMonthlyPayment, 'monthly payment')
  const originalSchedule = buildFrenchMortgageScheduleFromBalance({
    currentBalance: originalPrincipal,
    annualInterestRate,
    monthlyPayment,
    asOfDate,
  })
  const balanceBeforeRepayment =
    elapsedMonths === 0 ? originalPrincipal : originalSchedule[elapsedMonths - 1]?.remainingBalance
  if (!Number.isFinite(balanceBeforeRepayment) || balanceBeforeRepayment <= 0) {
    throw new RangeError('The repayment must happen before the mortgage is repaid')
  }

  const repaymentApplied = roundMoneyOrZero(Math.min(lumpSum, balanceBeforeRepayment))
  const balanceAfterRepayment = roundMoneyOrZero(balanceBeforeRepayment - repaymentApplied)
  const remainingTermMonths = contractualMonths - elapsedMonths
  const originalRemainingSchedule = originalSchedule.slice(elapsedMonths)
  const originalRemainingInterest = totalScheduleInterest(originalRemainingSchedule)

  const reducedMonthlyPayment = calculateFrenchMortgageMonthlyPayment({
    principal: balanceAfterRepayment,
    annualInterestRate,
    termMonths: remainingTermMonths,
  })
  const reducedPaymentSchedule =
    balanceAfterRepayment === 0 ?
      [] :
      buildFrenchMortgageScheduleFromBalance({
          currentBalance: balanceAfterRepayment,
          annualInterestRate,
          monthlyPayment: reducedMonthlyPayment,
          asOfDate,
        })
  const shortenedTermSchedule =
    balanceAfterRepayment === 0 ?
      [] :
      buildFrenchMortgageScheduleFromBalance({
          currentBalance: balanceAfterRepayment,
          annualInterestRate,
          monthlyPayment,
          asOfDate,
        })

  return {
    monthlyPayment,
    balanceBeforeRepayment: roundMoneyOrZero(balanceBeforeRepayment),
    repaymentApplied,
    balanceAfterRepayment,
    remainingTermMonths,
    reducePayment: {
      monthlyPayment: reducedMonthlyPayment,
      monthlyCashFlowImprovement: roundMoneyOrZero(
        Math.max(0, monthlyPayment - reducedMonthlyPayment),
      ),
      interestSaved: roundMoneyOrZero(
        Math.max(0, originalRemainingInterest - totalScheduleInterest(reducedPaymentSchedule)),
      ),
      schedule: reducedPaymentSchedule,
    },
    shortenTerm: {
      monthlyPayment,
      remainingPayments: shortenedTermSchedule.length,
      monthsEarlier: Math.max(0, remainingTermMonths - shortenedTermSchedule.length),
      interestSaved: roundMoneyOrZero(
        Math.max(0, originalRemainingInterest - totalScheduleInterest(shortenedTermSchedule)),
      ),
      schedule: shortenedTermSchedule,
    },
  }
}

/**
 * Reconstructs a mortgage balance at a date by replaying contractual payments after a recorded
 * balance anchor. The anchor is an observed historical fact, not a projection starting balance.
 */
export function calculateMortgageBalanceFromAnchor(mortgage, asOfDate) {
  if (mortgage?.schemaVersion !== 2 || !mortgage.balanceAnchor) {
    throw new Error('A mortgage balance anchor is required')
  }
  const anchorAmount = requireMoneyWithAtMostTwoDecimals(
    mortgage.balanceAnchor.amount,
    'anchor balance',
  )
  const anchorDate = requireCanonicalDate(mortgage.balanceAnchor.date, 'anchor date')
  const startDate = requireCanonicalDate(mortgage.startDate, 'start date')
  const valuationDate = requireCanonicalDate(asOfDate, 'valuation date')
  const monthlyPayment = requireMoneyWithAtMostTwoDecimals(
    mortgage.monthlyPayment,
    'monthly payment',
  )
  const annualInterestRate = requireNonNegativeNumber(
    mortgage.annualInterestRate,
    'annual interest rate',
  )
  if (valuationDate <= anchorDate || anchorAmount === 0) return roundMoneyOrZero(anchorAmount)
  if (monthlyPayment === 0) throw new Error('A positive monthly payment is required')

  let balance = roundMoneyOrZero(anchorAmount)
  for (let paymentNumber = 1; paymentNumber <= MAX_MORTGAGE_SCHEDULE_MONTHS; paymentNumber += 1) {
    const paymentDate = addCalendarMonthsClamped(startDate, paymentNumber)
    if (paymentDate <= anchorDate) continue
    if (paymentDate > valuationDate || balance === 0) return balance
    balance = calculateFrenchMortgagePaymentStep({
      balance,
      annualInterestRate,
      monthlyPayment,
      settleResidual: isFinalContractualPayment(mortgage.termMonths, paymentNumber),
    }).remainingBalance
  }
  throw new Error('The mortgage cannot be repaid within the supported projection period')
}

/** Returns whether a mortgage still has a contractual payment due within a calendar month. */
export function isMortgagePaymentDueInCalendarMonth(mortgage, year, monthIndex) {
  const startDate = requireCanonicalDate(mortgage?.startDate, 'start date')
  const firstPaymentDate = addCalendarMonthsClamped(startDate, 1)
  const monthEnd = new Date(Date.UTC(Number(year), Number(monthIndex) + 1, 0))
    .toISOString()
    .slice(0, 10)
  if (monthEnd < firstPaymentDate) return false
  const dayBeforeMonth = new Date(Date.UTC(Number(year), Number(monthIndex), 0))
    .toISOString()
    .slice(0, 10)
  return calculateMortgageBalanceFromAnchor(mortgage, dayBeforeMonth) > 0
}

/**
 * Number of contractual payments still to be made after `asOfDate`, counted from the start date and
 * the contractual term. Debt plans use it to know which of their payments is the last one.
 */
export function remainingContractualPayments({ startDate, termMonths }, asOfDate) {
  const term = Number(termMonths)
  if (!Number.isInteger(term) || term <= 0) return null
  const start = requireCanonicalDate(startDate, 'mortgage start date')
  const asOf = canonicalProjectionDate(asOfDate)
  try {
    return Math.max(0, term - (firstPaymentNumberAfter(start, asOf) - 1))
  } catch {
    return 0
  }
}

/** The payment number `paymentNumber` is the last of a contract of `termMonths` payments, or later. */
function isFinalContractualPayment(termMonths, paymentNumber) {
  const term = Number(termMonths)
  return Number.isInteger(term) && term > 0 && paymentNumber >= term
}

/**
 * Returns the first contractual payment index strictly after an anchor.
 */
function firstPaymentNumberAfter(startDate, asOfDate) {
  for (let paymentNumber = 1; paymentNumber <= MAX_MORTGAGE_SCHEDULE_MONTHS; paymentNumber += 1) {
    if (addCalendarMonthsClamped(startDate, paymentNumber) > asOfDate) return paymentNumber
  }
  throw new RangeError('The projection date exceeds the supported mortgage schedule')
}

/**
 * Sums schedule interest using canonical money precision.
 */
export function totalScheduleInterest(schedule) {
  return roundMoneyOrZero(schedule.reduce((total, payment) => total + payment.interest, 0))
}

/**
 * Returns a canonical date from a supported projection input.
 */
function canonicalProjectionDate(value) {
  return value instanceof Date ?
    dateInFinancialTimeZone(value) :
    requireCanonicalDate(value, 'projection date')
}

/**
 * Returns validated money with at most two decimals or throws when the supplied value is invalid.
 */
function requireMoneyWithAtMostTwoDecimals(value, label) {
  const number = requireNonNegativeNumber(value, label)
  if (roundMoneyOrZero(number) !== number) throw new Error(`A valid ${label} is required`)
  return number
}

/**
 * Returns validated non negative number or throws when the supplied value is invalid.
 */
function requireNonNegativeNumber(value, label) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) throw new RangeError(`A valid ${label} is required`)
  return number
}

/**
 * Returns validated positive integer or throws when the supplied value is invalid.
 */
function requirePositiveInteger(value, label) {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) throw new RangeError(`A valid ${label} is required`)
  return number
}

function requirePositiveNumber(value, label) {
  const number = requireNonNegativeNumber(value, label)
  if (number <= 0) throw new RangeError(`A positive ${label} is required`)
  return number
}

/** Returns a validated non-negative integer or throws when the supplied value is invalid. */
function requireNonNegativeInteger(value, label) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0) throw new RangeError(`A valid ${label} is required`)
  return number
}
