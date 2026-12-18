/**
 * Repayment of every debt of a Your Strategy scenario. The extra monthly payment (the debt share of
 * the allocation) goes to the debt with the highest interest rate; once it is repaid the payment
 * moves to the next one, and so on until all of them are repaid. Each debt also keeps paying its own
 * regular installment, which is already part of Cost of Life, so it only moves principal.
 *
 * This is the only implementation of that rule: the asset path, net worth, Freedom and Monte Carlo
 * all read this plan, so they cannot disagree about when a debt is repaid or how much was paid.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import { calculateFrenchMortgagePaymentStep } from '../liabilities/mortgage.js'

/**
 * Orders debts for repayment: higher interest first, then the smaller balance (it is repaid sooner),
 * then the id so the order is always the same.
 */
export function orderDebtsForPayoff(debts = []) {
  return [...debts].sort(
    (left, right) =>
      (Number(right.annualInterestRate) || 0) - (Number(left.annualInterestRate) || 0) ||
      (Number(left.balance) || 0) - (Number(right.balance) || 0) ||
      String(left.id).localeCompare(String(right.id)),
  )
}

/**
 * Builds the repayment plan of a list of amortizable debts over `months`.
 *
 * `debts`: `[{ id, balance, annualInterestRate, monthlyPayment, remainingPayments? }]`. With
 * `remainingPayments` (contractual payments still to be made) the last one settles the cents left by
 * the rounded installment. A debt whose installment does not
 * cover its interest cannot be amortized: it is left out of the plan and reported in `failed`.
 *
 * Returns:
 * - `order`: debt ids in repayment order.
 * - `extraPayments[month]`: extra payment actually applied in that month. It is lower than the
 *   monthly extra payment once the last debt is repaid; the rest is no longer needed for debt.
 * - `debts[id]`: `{ installment, payoffMonth, reductions, schedule }`, where `reductions[month]` is
 *   the cumulative principal repaid (regular installments plus extra payments), `payoffMonth` the
 *   month the balance reaches zero (`null` if it does not within the horizon) and `schedule` the
 *   payments made until then, one entry per month (`payment`, `interest`, `principal` and
 *   `extraPayment` include the extra payment; `remainingBalance` is the balance afterwards).
 * - `allPaidMonth`: the month all debts are repaid, or `null` if there is none or not all are
 *   repaid within the horizon. Their installments stop being paid from the following month.
 * - `installmentTotal`: sum of the regular installments of the debts in the plan.
 */
export function buildDebtPayoffPlan({ debts = [], monthlyExtraPayment = 0, months = 0 } = {}) {
  const horizon = Math.max(0, Math.round(Number(months) || 0))
  const extraPayment = money(Math.max(0, Number(monthlyExtraPayment) || 0))
  const failed = []
  const tracks = []

  for (const debt of orderDebtsForPayoff(debts)) {
    const balance = money(Math.max(0, Number(debt.balance) || 0))
    if (!(balance > 0)) continue
    const track = {
      id: debt.id,
      annualInterestRate: Number(debt.annualInterestRate) || 0,
      monthlyPayment: Number(debt.monthlyPayment) || 0,
      remainingPayments: Number.isInteger(debt.remainingPayments) ? debt.remainingPayments : null,
      balance,
      paid: 0,
      payoffMonth: null,
      reductions: [0],
      schedule: [],
    }
    try {
      calculateFrenchMortgagePaymentStep({ ...track, balance })
    } catch (error) {
      failed.push({ id: debt.id, message: error.message })
      continue
    }
    tracks.push(track)
  }

  const extraPayments = [0]
  for (let month = 1; month <= horizon; month += 1) {
    for (const track of tracks) {
      if (!(track.balance > 0)) continue
      const step = calculateFrenchMortgagePaymentStep({
        balance: track.balance,
        annualInterestRate: track.annualInterestRate,
        monthlyPayment: track.monthlyPayment,
        settleResidual: track.remainingPayments != null && month >= track.remainingPayments,
      })
      track.balance = step.remainingBalance
      track.paid = money(track.paid + step.principal)
      track.step = step
    }
    let available = extraPayment
    let applied = 0
    for (const track of tracks) {
      if (!(available > 0)) break
      if (!(track.balance > 0)) continue
      const extra = Math.min(available, track.balance)
      track.balance = money(track.balance - extra)
      track.paid = money(track.paid + extra)
      available = money(available - extra)
      applied = money(applied + extra)
      track.extra = extra
    }
    extraPayments.push(applied)
    for (const track of tracks) {
      if (track.step) {
        const extra = track.extra || 0
        track.schedule.push({
          paymentNumber: month,
          payment: money(track.step.payment + extra),
          interest: track.step.interest,
          principal: money(track.step.principal + extra),
          extraPayment: extra,
          remainingBalance: track.balance,
        })
      }
      track.step = null
      track.extra = 0
      track.reductions.push(track.paid)
      if (track.payoffMonth == null && !(track.balance > 0)) track.payoffMonth = month
    }
  }

  const allRepaid = tracks.length > 0 && tracks.every(({ payoffMonth }) => payoffMonth != null)
  const allPaidMonth = allRepaid ? Math.max(...tracks.map(({ payoffMonth }) => payoffMonth)) : null

  return {
    order: tracks.map(({ id }) => id),
    extraPayments,
    debts: Object.fromEntries(
      tracks.map(({ id, monthlyPayment, payoffMonth, reductions, schedule }) => [
        id,
        { installment: money(monthlyPayment), payoffMonth, reductions, schedule },
      ]),
    ),
    allPaidMonth,
    installmentTotal: money(tracks.reduce((sum, { monthlyPayment }) => sum + monthlyPayment, 0)),
    failed,
  }
}
