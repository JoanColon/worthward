import { mortgageDetailFromLiability } from './mortgage-liability-adapter'
import { strategyDebtInput } from './calculation-context'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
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

/** The longest repayment the amortization engine supports, in months. */
const MAX_PAYOFF_MONTHS = 1_200

/**
 * How a Your Strategy scenario repays its debts: the plan of `buildDebtPayoffPlan` run until every
 * debt is repaid, shown against each debt's regular schedule. Every debt of `debts` (see
 * `strategyEligibleDebts`) has the shape of `calculateDebtPayoffImpact`, but its `accelerated`
 * part follows the plan, where the extra payment moves from one debt to the next.
 *
 * Also returns `order` (debts in repayment order), `allPaidDate` (when the last debt is repaid) and
 * the months and interest saved against the regular schedules, for all the debts together.
 */
export function calculateStrategyDebtPayoff({
  debts = [],
  extraMonthlyPayment = 0,
  asOfDate = new Date(),
} = {}) {
  const plan = buildDebtPayoffPlan({
    debts: debts.map((debt) => strategyDebtInput(debt, asOfDate)),
    monthlyExtraPayment: extraMonthlyPayment,
    months: MAX_PAYOFF_MONTHS,
  })
  const byDebt = {}
  for (const id of plan.order) {
    const debt = debts.find((candidate) => candidate.id === id)
    const regular = calculateDebtPayoffImpact({ liability: debt, asOfDate })
    const planned = plan.debts[id]
    if (!regular || planned.payoffMonth == null) continue
    const schedule = planned.schedule.map((step) => ({
      ...step,
      date: regular.schedule[step.paymentNumber - 1]?.date ?? null,
    }))
    const interest = money(schedule.reduce((sum, { interest: paid }) => sum + paid, 0))
    byDebt[id] = {
      ...regular,
      balance: money(Number(debt.balance) || 0),
      accelerated: {
        ...regular.accelerated,
        extraMonthlyPayment: money(extraMonthlyPayment),
        remainingPayments: planned.payoffMonth,
        payoffDate: schedule.at(-1)?.date ?? null,
        totalRemainingInterest: interest,
        monthsEarlier: Math.max(0, regular.schedule.length - planned.payoffMonth),
        interestSaved: money(Math.max(0, regular.totalRemainingInterest - interest)),
        schedule,
      },
    }
  }
  const paid = plan.order.map((id) => byDebt[id]).filter(Boolean)
  const last = paid.reduce(
    (latest, { accelerated }) =>
      accelerated.remainingPayments > (latest?.accelerated.remainingPayments ?? 0)
        ? { accelerated }
        : latest,
    null,
  )
  const regularMonths = Math.max(0, ...paid.map(({ schedule }) => schedule.length))
  const combined = combineDebtSchedules(paid)
  return {
    plan,
    order: plan.order,
    debts: byDebt,
    combined,
    allPaidMonth: plan.allPaidMonth,
    allPaidDate: paid.length === plan.order.length ? (last?.accelerated.payoffDate ?? null) : null,
    monthsEarlier: plan.allPaidMonth == null ? 0 : Math.max(0, regularMonths - plan.allPaidMonth),
    interestSaved: money(paid.reduce((sum, { accelerated }) => sum + accelerated.interestSaved, 0)),
    /** Balance still owed on the debts of the plan after `month` months. */
    remainingBalanceAt: (month) =>
      money(
        plan.order.reduce((sum, id) => {
          const { reductions } = plan.debts[id]
          const debt = debts.find((candidate) => candidate.id === id)
          const repaid = reductions[Math.min(Math.max(0, month), reductions.length - 1)]
          return sum + Math.max(0, (Number(debt.balance) || 0) - repaid)
        }, 0),
      ),
  }
}

/**
 * All the debts as one: the balance still owed after each payment, following the regular schedules
 * and following the strategy. The dates are those of the longest schedule. `startingBalance` is
 * what is owed now.
 */
function combineDebtSchedules(debts) {
  const longest = debts.reduce(
    (current, debt) => (debt.schedule.length > (current?.schedule.length ?? 0) ? debt : current),
    null,
  )
  const owed = (schedules, index) =>
    money(schedules.reduce((sum, schedule) => sum + (schedule[index]?.remainingBalance ?? 0), 0))
  const regular = debts.map(({ schedule }) => schedule)
  const strategy = debts.map(({ accelerated }) => accelerated.schedule)
  const strategyMonths = Math.max(0, ...strategy.map((schedule) => schedule.length))
  const entries = (schedules, length) =>
    (longest?.schedule || []).slice(0, length).map(({ paymentNumber, date }, index) => ({
      paymentNumber,
      date,
      remainingBalance: owed(schedules, index),
    }))
  return {
    currentDate: longest?.currentDate ?? '',
    startingBalance: money(debts.reduce((sum, { balance }) => sum + balance, 0)),
    normalSchedule: entries(regular, Infinity),
    acceleratedSchedule: entries(strategy, strategyMonths),
    normalPayoffDate: longest?.schedule.at(-1)?.date ?? null,
  }
}
