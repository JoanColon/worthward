/**
 * Dynamic engine of Your Strategy: the only monthly recurrence of income, spending, savings, assets
 * and debts. The deterministic projection and every sampled trajectory run through `walkStrategy` and
 * differ only in the growth factors. Contract and reference examples:
 * `docs/plans/completed/dynamic-strategy-contract.md`.
 *
 * Point 0 is today and the flows of month `m` happen between points `m - 1` and `m`. Everything that
 * depends on a balance uses its opening value, so the savings of a month never feed that month's
 * income. Nothing is rounded between months except debts, which are paid in cents. Amounts are
 * nominal: spending and income already carry their growth and must not be inflated again.
 */
import { compoundReturnFactorForMonths } from '../core/rates.js'
import { roundMoneyOrZero as money } from '../core/money.js'
import { calculateFundedYears, calculateSafetyCoverageMonths } from '../positions/metrics.js'
import {
  debtInstallment,
  finalSettlement,
  openDebtTracks,
  payExtraPrincipal,
} from './debt-payoff-plan.js'
import {
  DEFAULT_FREED_DEBT_PAYMENTS,
  investmentTypeDefinitions,
  normalizeStrategyForOptions,
} from './what-if.js'

const CLASS_IDS = Object.freeze(investmentTypeDefinitions.map(({ id }) => id))
/** Business Equity is wealth, but not wealth that can pay the Cost of Life. */
const COVERAGE_CLASS_IDS = Object.freeze(CLASS_IDS.filter((id) => id !== 'businessEquity'))

const amount = (value) => Number(value) || 0
const sumOf = (ids, values) => {
  let total = 0
  for (const id of ids) total += values[id]
  return total
}

/** `index[m]`: growth of a flow of month `m` since month 1, whose amounts are today's. */
function flowIndex(annualPercent, months) {
  return Array.from({ length: months + 1 }, (_, month) =>
    compoundReturnFactorForMonths(annualPercent, month - 1),
  )
}

/** Share of the investment contribution each class receives; without a mix, the stock market. */
function contributionShares(mix = {}) {
  const shares = Object.fromEntries(CLASS_IDS.map((id) => [id, amount(mix[id]?.allocation) / 100]))
  if (!(sumOf(CLASS_IDS, shares) > 0)) shares.stockMarket = 1
  return shares
}

/**
 * Resolves once what every trajectory shares.
 *
 * @param opening monthly flows and balances of today, for the member scope:
 *   - `ordinaryIncome`, `unlinkedIncome` (available investment income without an asset) and
 *     `costOfLife`, monthly;
 *   - `cash`, `balances` by class and optional `costBasis` by class (the balance without it);
 *   - `debts`: the input of `openDebtTracks` plus `linkedPayment`, the monthly expense registered for
 *     it. Only the part of the installment that expense covers is taken out of Living Expenses;
 *   - `modeledRealEstate[m]`: value of the properties that follow their own model, or `null`;
 *   - `otherNetWorth[m]`: what Net Worth counts outside the recurrence (other assets minus the
 *     liabilities that are not in `debts`). A single number is constant.
 * @param assumptions the result of `resolveStrategyAssumptions`.
 */
export function prepareStrategy({ opening = {}, assumptions, scenario = {} }) {
  const months = Math.max(1, Math.round(Number(scenario.horizonYears ?? 20) * 12))
  const { tracks, failed } = openDebtTracks(opening.debts)
  const linkedPayments = new Map(
    (opening.debts || []).map(({ id, linkedPayment }) => [id, Math.max(0, amount(linkedPayment))]),
  )
  const debts = tracks.map((track) => ({
    ...track,
    // The installment that is a Debt Payment; the rest of the expense stays in Living Expenses.
    payment: Math.min(track.monthlyPayment, linkedPayments.get(track.id)),
  }))
  // A debt that cannot be amortized keeps its balance.
  const failedBalance = failed.reduce(
    (sum, { id }) => sum + amount(opening.debts.find((debt) => debt.id === id)?.balance),
    0,
  )
  const { otherNetWorth = 0 } = opening
  const balances = Object.fromEntries(
    CLASS_IDS.map((id) => [id, Math.max(0, amount(opening.balances?.[id]))]),
  )
  return {
    months,
    debts,
    failedDebts: failed,
    allocation: normalizeStrategyForOptions(scenario.allocation, { cash: true, debt: debts.length > 0 }),
    shares: contributionShares(scenario.investmentMix),
    spendsFreedPayments:
      (scenario.freedDebtPayments ?? DEFAULT_FREED_DEBT_PAYMENTS) === 'spend',
    cashTargetMonths: scenario.cashTargetMonths ?? 12,
    ordinaryIncome: amount(opening.ordinaryIncome),
    unlinkedIncome: amount(opening.unlinkedIncome),
    livingExpenses: amount(opening.costOfLife) - debts.reduce((sum, { payment }) => sum + payment, 0),
    cash: Math.max(0, amount(opening.cash)),
    balances,
    costBasis: Object.fromEntries(
      CLASS_IDS.map((id) => [id, amount(opening.costBasis?.[id] ?? balances[id])]),
    ),
    modeledRealEstate: opening.modeledRealEstate || null,
    otherNetWorth: Array.from(
      { length: months + 1 },
      (_, month) => (Array.isArray(otherNetWorth) ? amount(otherNetWorth[month]) : amount(otherNetWorth)) - failedBalance,
    ),
    // One month further than the horizon: a point's Cost of Life is the one of the next month.
    incomeIndex: flowIndex(assumptions.ordinaryIncomeGrowth.value, months + 1),
    inflationIndex: flowIndex(assumptions.inflationPercent, months + 1),
    cashRates: monthlyRates(assumptions.cash),
    classRates: Object.fromEntries(
      CLASS_IDS.map((id) => [id, monthlyRates(assumptions.classes[id])]),
    ),
  }
}

/** Income of a class is spread over twelve months, as Income does; Cash brings its own rates. */
function monthlyRates({
  appreciation,
  grossYield,
  netYieldPercent,
  reinvestment,
  monthlyRates: own = null,
}) {
  return {
    growthFactor: compoundReturnFactorForMonths(appreciation.value, 1),
    netYield: netYieldPercent / 1200,
    tax: (grossYield.value - netYieldPercent) / 1200,
    reinvested: reinvestment.value / 100,
    ...own,
  }
}

/**
 * Runs the recurrence until the horizon or the first month whose Savings Capacity is negative, which is
 * not viable: a deficit is never turned into zero savings.
 *
 * `growthFactorsForMonth(month)` returns the monthly appreciation factor by class (the deterministic
 * ones without it); income always follows the opening balance. `allocateSavings: false` is the line
 * without a strategy: the same flows, with the savings left out of Cash, investments and debts.
 * `onMonth(state)` observes unrounded state from point 0; the state is reused, so copy what is kept.
 */
export function walkStrategy(
  prepared,
  { growthFactorsForMonth = null, onMonth = () => {}, allocateSavings = true } = {},
) {
  const { months, allocation, shares, classRates, cashRates, inflationIndex, modeledRealEstate } =
    prepared
  const tracks = prepared.debts.map((debt) => ({ ...debt, installment: null, interestPaid: 0 }))
  const balances = { ...prepared.balances }
  const costBasis = { ...prepared.costBasis }
  const constantFactors = Object.fromEntries(
    CLASS_IDS.map((id) => [id, classRates[id].growthFactor]),
  )
  const assetShare = allocation.cash + allocation.invest
  const cashRatio = assetShare > 0 ? allocation.cash / assetShare : 1
  const classIncome = Object.fromEntries(CLASS_IDS.map((id) => [id, 0]))
  const payoffMonths = {}
  // Installments already released to spending, in the prices of month 1.
  let releasedSpending = 0
  let cash = prepared.cash
  let living = 0
  let debtPayments = 0
  // Living Expenses without what a last installment leaves over: what goes on month after month.
  let recurringExpenses = 0

  /** Installments and spending of a month, known as soon as the previous one closes. */
  const openMonth = (month) => {
    recurringExpenses = (prepared.livingExpenses + releasedSpending) * inflationIndex[month]
    living = recurringExpenses
    debtPayments = 0
    for (const track of tracks) {
      track.installment = debtInstallment(track, month)
      if (!track.installment) continue
      const paid = Math.min(track.payment, track.installment.payment)
      debtPayments += paid
      // What the last installment leaves over follows the same choice as the released ones.
      if (prepared.spendsFreedPayments) living += track.payment - paid
    }
  }

  const state = { month: 0, balances, costBasis, flow: null }
  const observe = (month, flow) => {
    openMonth(month + 1)
    state.month = month
    state.cash = cash
    state.debt = 0
    for (const track of tracks) state.debt += track.balance
    state.debts = tracks
    state.costOfLife = living + debtPayments
    state.recurringExpenses = recurringExpenses
    state.netWorth =
      cash + sumOf(CLASS_IDS, balances) + prepared.otherNetWorth[month] - state.debt
    state.flow = flow
    onMonth(state)
  }
  observe(0, null)

  for (let month = 1; month <= months; month += 1) {
    const cashIncome = cash * cashRates.netYield
    const cashReinvested = cashIncome * cashRates.reinvested
    let investmentIncome = 0
    let incomeTax = cash * cashRates.tax
    let directReinvestment = cashReinvested
    for (const id of CLASS_IDS) {
      const rates = classRates[id]
      classIncome[id] = balances[id] * rates.netYield
      investmentIncome += classIncome[id]
      incomeTax += balances[id] * rates.tax
      directReinvestment += classIncome[id] * rates.reinvested
    }
    const ordinaryIncome = prepared.ordinaryIncome * prepared.incomeIndex[month]
    const totalNetIncome = ordinaryIncome + prepared.unlinkedIncome + investmentIncome + cashIncome
    const availableIncome = totalNetIncome - directReinvestment
    const savingsCapacity = availableIncome - living - debtPayments
    const flow = {
      ordinaryIncome,
      unlinkedIncome: prepared.unlinkedIncome,
      investmentIncome,
      cashIncome,
      incomeTax,
      totalNetIncome,
      directReinvestment,
      availableIncome,
      livingExpenses: living,
      debtPayments,
      savingsCapacity,
      toCash: 0,
      toInvestments: 0,
      toDebt: 0,
      debtPrincipal: 0,
      appreciation: 0,
    }
    if (money(savingsCapacity) < 0) {
      return {
        viability: {
          viableThroughMonth: month - 1,
          firstDeficitMonth: month,
          deficit: money(-savingsCapacity),
        },
        payoffMonths,
        interestPaid: interestByDebt(tracks),
        deficitFlow: flow,
      }
    }

    // Settling a debt beyond its installment takes the savings of the month and then Cash; what they
    // do not cover is still owed.
    const spendable = savingsCapacity + cash * Math.min(1, cashRates.growthFactor)
    let settled = 0
    for (const track of tracks) {
      if (!track.installment) continue
      const settlement = finalSettlement(track, track.installment)
      const paid = Math.min(settlement, Math.max(0, Math.floor((spendable - settled) * 100) / 100))
      settled += paid
      flow.debtPrincipal += track.installment.principal - settlement
      track.interestPaid += track.installment.interest
      track.balance = money(track.installment.remainingBalance + settlement - paid)
    }
    const allocated = Math.max(0, savingsCapacity - settled)
    flow.toDebt = settled
    flow.toCash = savingsCapacity - settled - allocated
    if (allocateSavings) {
      const extra = payExtraPrincipal(tracks, money((allocated * allocation.debt) / 100))
      // What the debts did not need joins Cash and investments, in their own ratio.
      const unused = (allocated * allocation.debt) / 100 - extra
      const saved = (allocated * allocation.cash) / 100 + unused * cashRatio
      flow.toDebt += extra
      flow.toCash += saved
      flow.toInvestments = allocated - extra - saved
    }
    for (const track of tracks) {
      if (!track.installment || track.balance > 0) continue
      payoffMonths[track.id] = month
      // Spent at its amount from next month on, when it starts growing with inflation.
      if (prepared.spendsFreedPayments) releasedSpending += track.payment / inflationIndex[month + 1]
    }

    const factors = growthFactorsForMonth ? growthFactorsForMonth(month) : constantFactors
    for (const id of CLASS_IDS) {
      const opening = balances[id]
      let grown = opening * factors[id]
      if (id === 'realEstate' && modeledRealEstate) {
        // Properties with their own model are worth what it says; only the rest takes the factor.
        const rest = Math.max(0, opening - modeledRealEstate[month - 1])
        grown = rest * factors[id] + modeledRealEstate[month]
      }
      flow.appreciation += grown - opening
      const added = classIncome[id] * classRates[id].reinvested + flow.toInvestments * shares[id]
      balances[id] = grown + added
      costBasis[id] += added
    }
    const cashGrowth = cash * (cashRates.growthFactor - 1)
    flow.appreciation += cashGrowth
    cash += cashGrowth + cashReinvested + flow.toCash
    observe(month, flow)
  }

  return {
    viability: { viableThroughMonth: months, firstDeficitMonth: null, deficit: 0 },
    payoffMonths,
    interestPaid: interestByDebt(tracks),
    deficitFlow: null,
  }
}

const interestByDebt = (tracks) =>
  Object.fromEntries(tracks.map(({ id, interestPaid }) => [id, money(interestPaid)]))

const moneyValues = (values) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, money(value)]))

/**
 * What the coverage goals read of a state: nominal wealth over the nominal Cost of Life. Without a
 * positive Cost of Life the coverages are `null`: undefined, not zero.
 */
export function strategyCoverage({ cash, balances, costOfLife }) {
  const availableWealth = Math.max(0, cash + sumOf(COVERAGE_CLASS_IDS, balances))
  return {
    availableWealth,
    freedomYears: calculateFundedYears(availableWealth, costOfLife * 12),
    safetyMonths: calculateSafetyCoverageMonths(Math.max(0, cash), costOfLife * 12),
  }
}

const coverageValue = (value) => (value == null ? null : money(value))

function projectionPoint(state, inflationFactor, cashTargetMonths) {
  const coverage = strategyCoverage(state)
  const investmentValue = sumOf(CLASS_IDS, state.balances)
  return {
    month: state.month,
    cash: money(state.cash),
    investmentValue: money(investmentValue),
    balances: moneyValues(state.balances),
    costBasis: moneyValues(state.costBasis),
    debts: Object.fromEntries(state.debts.map(({ id, balance }) => [id, balance])),
    debt: money(state.debt),
    netWorth: money(state.netWorth),
    // Cost of Life of the next month; `recurringExpenses` is the part that is not debt.
    costOfLife: money(state.costOfLife),
    recurringExpenses: money(state.recurringExpenses),
    cashTarget: money(state.costOfLife * cashTargetMonths),
    availableWealth: money(coverage.availableWealth),
    freedomYears: coverageValue(coverage.freedomYears),
    safetyMonths: coverageValue(coverage.safetyMonths),
    inflationFactor,
    flow: state.flow && moneyValues(state.flow),
  }
}

/** Runs the deterministic projection. Points stop at the last viable month. */
export function projectStrategy(options, { allocateSavings = true } = {}) {
  const prepared = prepareStrategy(options)
  const monthlyPoints = []
  const years = []
  let year = null
  const result = walkStrategy(prepared, {
    allocateSavings,
    onMonth(state) {
      monthlyPoints.push(
        projectionPoint(state, prepared.inflationIndex[state.month + 1], prepared.cashTargetMonths),
      )
      if (!state.flow) return
      if ((state.month - 1) % 12 === 0) {
        year = { year: years.length + 1, months: 0, flow: {} }
        years.push(year)
      }
      year.months += 1
      // Summed before rounding, so a year does not add up the cents of its months.
      for (const [key, value] of Object.entries(state.flow)) {
        year.flow[key] = (year.flow[key] || 0) + value
      }
    },
  })
  const lastMonth = result.viability.viableThroughMonth
  return {
    allocation: prepared.allocation,
    viability: result.viability,
    deficitFlow: result.deficitFlow && moneyValues(result.deficitFlow),
    monthlyPoints,
    points: monthlyPoints.filter(({ month }) => month % 12 === 0 || month === lastMonth),
    // The last year is partial (`months` below 12) when the projection stops before its end.
    years: years.map((entry) => ({ ...entry, flow: moneyValues(entry.flow) })),
    debts: Object.fromEntries(
      prepared.debts.map(({ id, monthlyPayment, payment }) => [
        id,
        {
          installment: money(monthlyPayment),
          payment,
          payoffMonth: result.payoffMonths[id] ?? null,
          interestPaid: result.interestPaid[id],
        },
      ]),
    ),
    failedDebts: prepared.failedDebts,
    cashTargetMonth:
      monthlyPoints.find(({ cash, cashTarget }) => cashTarget > 0 && cash >= cashTarget)?.month ??
      null,
  }
}

/** First point that covers `target` years of Cost of Life, or `null` within the viable months. */
export function findFreedomMonth(monthlyPoints = [], target = 0) {
  if (!(target > 0)) return null
  return monthlyPoints.find(({ freedomYears }) => freedomYears >= target)?.month ?? null
}
