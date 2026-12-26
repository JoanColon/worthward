/**
 * Repayment of every debt of a Your Strategy scenario. The extra monthly payment (the debt share of
 * the allocation) goes to the debt with the highest interest rate; once it is repaid the payment
 * moves to the next one, and so on until all of them are repaid. Each debt also keeps paying its own
 * regular installment.
 *
 * This is the only implementation of that rule. The engine (`strategy-engine.js`) advances these
 * tracks month by month, so every page and Monte Carlo agree about when a debt is repaid.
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
 * Opens the debts a strategy can amortize, in repayment order. A debt whose installment does not cover
 * its interest is left out and reported in `failed`. With `remainingPayments` (contractual payments
 * still to be made) the last one settles the cents left by the rounded installment.
 */
export function openDebtTracks(debts = []) {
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
    }
    try {
      calculateFrenchMortgagePaymentStep(track)
    } catch (error) {
      failed.push({ id: debt.id, message: error.message })
      continue
    }
    tracks.push(track)
  }
  return { tracks, failed }
}

/** The regular installment a debt pays in `month`, or `null` once it is repaid. Changes nothing. */
export function debtInstallment(track, month) {
  if (!(track.balance > 0)) return null
  return calculateFrenchMortgagePaymentStep({
    balance: track.balance,
    annualInterestRate: track.annualInterestRate,
    monthlyPayment: track.monthlyPayment,
    settleResidual: track.remainingPayments != null && month >= track.remainingPayments,
  })
}

/**
 * What the last contractual installment asks for beyond the regular one, to settle the debt. No expense
 * has it: usually a few cents, more when the balance does not match the payments that are left.
 */
export function finalSettlement(track, installment) {
  return money(Math.max(0, installment.payment - track.monthlyPayment))
}

/**
 * Pays `amount` of extra principal to the open debts, in order. Returns what was applied, which is
 * lower than `amount` when it repays all of them.
 */
export function payExtraPrincipal(tracks, amount) {
  let available = amount
  let applied = 0
  for (const track of tracks) {
    if (!(available > 0)) break
    if (!(track.balance > 0)) continue
    const extra = Math.min(available, track.balance)
    track.balance = money(track.balance - extra)
    available = money(available - extra)
    applied = money(applied + extra)
  }
  return applied
}
