/**
 * The Retirement sustainability hypothesis of Your Strategy: it combines the accumulation projection
 * (what the portfolio and the Cost of Life are when retirement starts) with the transient
 * assumptions the user edits, and runs the shared retirement engine. Nothing here is persisted.
 *
 * A monetary input that has a model source (the starting portfolio and the annual Cost of Life) is
 * either linked (`null` in the state: it follows the projection) or manual (a number: it keeps its
 * nominal amount whatever changes). Linked is never decided by comparing values.
 */
import {
  buildRetirementStart,
  defaultRetirementYear,
  retirementGrowthFactors,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'
import {
  constantGrowthFactors,
  projectRetirement,
} from '../../../functions/shared/plan/retirement-withdrawals.js'

export const RETIREMENT_DURATIONS = Object.freeze([20, 30, 40, 50])
export const MIN_WITHDRAWAL_RATE_PERCENT = 1
export const MAX_WITHDRAWAL_RATE_PERCENT = 8
export const WITHDRAWAL_RATE_STEP = 0.25
/** A Cash share above this raises a warning: Cash is the buffer people keep for emergencies. */
export const HIGH_CASH_SHARE = 0.25

export const DEFAULT_RETIREMENT_STATE = Object.freeze({
  retirementYear: null,
  years: 30,
  strategy: 'fixed',
  ratePercent: 4,
  startingPortfolio: null,
  annualCost: null,
  otherIncome: 0,
})

const nonNegative = (value) => Number.isFinite(Number(value)) && Number(value) >= 0

/**
 * Clamps an edited state to what the engine accepts; invalid values keep the previous one.
 */
export function normalizeRetirementState(next, previous = DEFAULT_RETIREMENT_STATE) {
  const merged = { ...previous, ...next }
  const choose = (value, fallback, valid) => (valid(value) ? value : fallback)
  return {
    retirementYear: choose(
      merged.retirementYear,
      previous.retirementYear,
      (value) => value == null || Number.isInteger(Number(value)),
    ),
    years: choose(Number(merged.years), previous.years, (value) =>
      RETIREMENT_DURATIONS.includes(value),
    ),
    strategy: choose(merged.strategy, previous.strategy, (value) =>
      ['fixed', 'percentage'].includes(value),
    ),
    ratePercent: choose(
      Number(merged.ratePercent),
      previous.ratePercent,
      (value) => value >= MIN_WITHDRAWAL_RATE_PERCENT && value <= MAX_WITHDRAWAL_RATE_PERCENT,
    ),
    startingPortfolio: choose(
      merged.startingPortfolio,
      previous.startingPortfolio,
      (value) => value == null || nonNegative(value),
    ),
    annualCost: choose(
      merged.annualCost,
      previous.annualCost,
      (value) => value == null || nonNegative(value),
    ),
    otherIncome: choose(merged.otherIncome, previous.otherIncome, nonNegative),
  }
}

/**
 * Builds the retirement hypothesis.
 *
 * - `state`: the transient assumptions (see `DEFAULT_RETIREMENT_STATE`).
 * - `asOfDate`, `reachedMonth` (month the Freedom goal is reached, `null` if not within the
 *   projection) and `horizonYears` (saved) decide the default year.
 * - `projectionUntil(months)`: `{ monthlyPoints, debtPlan }` of the same strategy with at least that
 *   many months. It runs a temporary projection when the saved horizon is shorter; it never changes
 *   the saved scenario.
 * - `scenario`: the assumptions of Settings (returns, Cash return, inflation, investment mix).
 * - `liabilities`: whether the workspace has debts today and whether the repayment plan covers all of
 *   them. Debts are never repaid or deducted at the transition; they only raise a warning.
 */
export function buildRetirementPlan({
  state = DEFAULT_RETIREMENT_STATE,
  asOfDate,
  reachedMonth = null,
  horizonYears = 20,
  projectionUntil,
  scenario = {},
  liabilities = { present: false, allModeled: true },
}) {
  const defaultYear = defaultRetirementYear({ asOfDate, reachedMonth, horizonYears })
  const year = state.retirementYear ?? defaultYear.year
  const yearSource = state.retirementYear == null ? defaultYear.source : 'manual'
  const base = { year, yearSource, linked: { startingPortfolio: false, annualCost: false } }
  const when = retirementMonthForYear({ asOfDate, retirementYear: year })
  if (!when.valid) return { ...base, status: 'unavailable', reason: when.reason }

  const { monthlyPoints, debtPlan } = projectionUntil(when.month)
  const point = monthlyPoints[when.month]
  if (!point) return { ...base, status: 'unavailable', reason: 'beyondProjection' }

  const start = buildRetirementStart(point)
  const linked = {
    startingPortfolio: state.startingPortfolio == null,
    annualCost: state.annualCost == null,
  }
  const startingPortfolio = linked.startingPortfolio
    ? start.startingPortfolio
    : state.startingPortfolio
  const annualCost = linked.annualCost ? start.annualCost : state.annualCost
  // A manual portfolio keeps the proportions of the projection; a linked one is the projection.
  const composition = linked.startingPortfolio
    ? { source: 'reference', balances: start.balances }
    : scaleRetirementBalances({
        reference: start.balances,
        total: startingPortfolio,
        investmentMix: scenario.investmentMix,
      })
  const growth = retirementGrowthFactors({
    investmentReturns: scenario.investmentReturns,
    cashAnnualReturnPercent: scenario.cashAnnualReturnPercent,
  })
  const inputs = {
    balances: composition.balances,
    annualCostAtRetirement: annualCost,
    annualOtherIncomeAtRetirement: state.otherIncome,
    strategy: state.strategy,
    withdrawalRatePercent: state.ratePercent,
    inflationAnnualPercent: scenario.inflationAnnualPercent ?? 0,
    years: state.years,
  }
  const projection = projectRetirement(inputs, {
    growthFactorsForYear: constantGrowthFactors(growth),
  })
  const cashShare =
    projection.inputs.startingPortfolio > 0
      ? composition.balances.cash / projection.inputs.startingPortfolio
      : 0
  const modeledRepaid = debtPlan?.allPaidMonth != null && debtPlan.allPaidMonth <= when.month
  const debtPending = liabilities.present && !(liabilities.allModeled && modeledRepaid)
  return {
    ...base,
    status: 'ready',
    month: when.month,
    linked,
    reference: { startingPortfolio: start.startingPortfolio, annualCost: start.annualCost },
    effective: { startingPortfolio, annualCost, otherIncome: state.otherIncome },
    composition,
    growth,
    result: projection,
    warnings: {
      debtPending,
      realEstate: composition.balances.realEstate > 0,
      highCash: cashShare >= HIGH_CASH_SHARE,
      cashShare,
      zeroPortfolio: projection.inputs.startingPortfolio === 0,
      zeroCost: projection.summary.costIsZero,
    },
  }
}
