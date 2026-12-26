import { mortgageDetailFromLiability } from './mortgage-liability-adapter'
import { roundMoneyOrZero as money } from '../../../functions/shared/core/money.js'
import {
  buildFrenchMortgageScheduleFromBalance,
  compareFrenchMortgagePayoffScenarios,
} from '../../../functions/shared/liabilities/mortgage.js'

export function calculateDebtPayoffImpact({
  liability,
  extraMonthlyPayment = 0,
  asOfDate = new Date(),
} = {}) {
  const mortgage = mortgageDetailFromLiability(liability)
  if (!mortgage) return null

  try {
    const historySchedule = mortgageHistorySchedule(mortgage, asOfDate)
    const projection = compareFrenchMortgagePayoffScenarios({
      currentBalance: mortgage.currentBalance,
      annualInterestRate: mortgage.annualInterestRate,
      monthlyPayment: mortgage.monthlyPayment,
      extraMonthlyPayment,
      asOfDate,
      startDate: mortgage.startDate,
      termMonths: mortgage.termMonths,
    })
    return {
      modelType: 'mortgage',
      annualInterestRate: mortgage.annualInterestRate,
      originalPrincipal: mortgage.originalPrincipal,
      startDate: mortgage.startDate,
      currentDate: dateString(asOfDate),
      historySchedule,
      principalPaid: Math.max(0, mortgage.originalPrincipal - mortgage.currentBalance),
      progress:
        mortgage.originalPrincipal > 0
          ? Math.min(
              1,
              Math.max(
                0,
                (mortgage.originalPrincipal - mortgage.currentBalance) / mortgage.originalPrincipal,
              ),
            )
          : Number(mortgage.currentBalance <= 0),
      ...projection,
    }
  } catch {
    return null
  }
}

function dateString(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value || '').slice(0, 10)
}

function mortgageHistorySchedule(mortgage, asOfDate) {
  try {
    return buildFrenchMortgageScheduleFromBalance({
      currentBalance: mortgage.originalPrincipal,
      annualInterestRate: mortgage.annualInterestRate,
      monthlyPayment: mortgage.monthlyPayment,
      asOfDate: mortgage.startDate,
      startDate: mortgage.startDate,
      termMonths: mortgage.termMonths,
    }).filter(({ date }) => date < dateString(asOfDate))
  } catch {
    return []
  }
}

export function highestInterestModeledDebt(liabilities = []) {
  return (
    liabilities
      .filter(
        (liability) => Number(liability.balance ?? 1) > 0 && mortgageDetailFromLiability(liability),
      )
      .sort(
        (left, right) =>
          Number(right.detail.mortgage.annualInterestRate) -
          Number(left.detail.mortgage.annualInterestRate),
      )[0] || null
  )
}

/** Months until the last of these debts is repaid with its regular payments alone. */
export function regularPayoffMonths(debts = [], asOfDate = new Date()) {
  return Math.max(
    0,
    ...debts.map(
      (liability) => calculateDebtPayoffImpact({ liability, asOfDate })?.schedule.length ?? 0,
    ),
  )
}

/**
 * How a Your Strategy scenario repays its debts against their regular schedules, read from the
 * projection of the scenario. `projection` has to reach `regularPayoffMonths`, the longest a debt can
 * take, because the strategy never repays slower than the contract.
 *
 * - `debts[id]`: `{ balance, regular, payoffMonth, payoffDate }`, in the repayment order of `order`;
 * - `combined`: all the debts as one, for the chart;
 * - `allPaidMonth`, `allPaidDate`, `monthsEarlier` and `interestSaved`: for all of them together, `null`
 *   when the projection stops being viable before the last one is repaid.
 */
export function calculateStrategyDebtPayoff({ debts = [], projection, asOfDate = new Date() }) {
  const order = debts.map(({ id }) => id)
  const byDebt = Object.fromEntries(
    debts.flatMap((debt) => {
      const regular = calculateDebtPayoffImpact({ liability: debt, asOfDate })
      if (!regular) return []
      const { payoffMonth } = projection.debts[debt.id]
      const payoffDate = payoffMonth && (regular.schedule[payoffMonth - 1]?.date ?? null)
      return [[debt.id, { balance: money(debt.balance), regular, payoffMonth, payoffDate }]]
    }),
  )
  const entries = Object.values(byDebt)
  const last = entries.reduce(
    (latest, entry) => (entry.payoffMonth > (latest?.payoffMonth ?? 0) ? entry : latest),
    null,
  )
  const allPaid =
    order.length > 0 &&
    entries.length === order.length &&
    entries.every(({ payoffMonth }) => payoffMonth != null)
  const interest = (value) => order.reduce((sum, id) => sum + value(id), 0)
  return {
    order,
    debts: byDebt,
    combined: combineDebtSchedules(
      entries,
      projection.monthlyPoints,
      last && allPaid ? last : null,
    ),
    allPaidMonth: allPaid ? last.payoffMonth : null,
    allPaidDate: allPaid ? last.payoffDate : null,
    monthsEarlier: allPaid
      ? Math.max(
          0,
          Math.max(...entries.map(({ regular }) => regular.schedule.length)) - last.payoffMonth,
        )
      : null,
    interestSaved: allPaid
      ? money(
          Math.max(
            0,
            interest((id) => byDebt[id].regular.totalRemainingInterest) -
              interest((id) => projection.debts[id].interestPaid),
          ),
        )
      : null,
  }
}

/**
 * All the debts as one: the balance still owed after each payment, following the regular schedules and
 * following the strategy. The dates are those of the longest schedule.
 */
function combineDebtSchedules(debts, monthlyPoints, last) {
  const regular = debts.map(({ regular: { schedule } }) => schedule)
  const longest = regular.reduce(
    (current, schedule) => (schedule.length > current.length ? schedule : current),
    [],
  )
  const strategyMonths = last ? last.payoffMonth : monthlyPoints.length - 1
  const entries = (length, owed) =>
    longest.slice(0, length).map(({ paymentNumber, date }, index) => ({
      paymentNumber,
      date,
      remainingBalance: owed(index),
    }))
  return {
    currentDate: debts[0]?.regular.currentDate ?? '',
    startingBalance: money(debts.reduce((sum, { balance }) => sum + balance, 0)),
    normalSchedule: entries(longest.length, (index) =>
      money(regular.reduce((sum, schedule) => sum + (schedule[index]?.remainingBalance ?? 0), 0)),
    ),
    acceleratedSchedule: entries(strategyMonths, (index) => monthlyPoints[index + 1].debt),
    normalPayoffDate: longest.at(-1)?.date ?? null,
  }
}
