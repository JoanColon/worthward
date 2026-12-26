/**
 * Figures the pages show of a Your Strategy projection. Everything is read from the engine
 * (`strategy-engine.js`): nothing here projects, it only adds up months and splits totals.
 */
import { roundMoneyOrZero as money } from '../../../functions/shared/core/money.js'

/** Flows of the first month: today's Savings Capacity and what it is made of, viable or not. */
export function currentStrategyFlow({ monthlyPoints, deficitFlow }) {
  return monthlyPoints[1]?.flow ?? deficitFlow
}

/** A nominal amount of a projection point in today's money. */
export const presentValue = (value, { inflationFactor }) => money(value / inflationFactor)

/** What a balance started with, what the savings put into it and what it earned until `point`. */
function growthSummary({ starting, projected, contributions, point }) {
  return {
    starting,
    projected,
    projectedReal: presentValue(projected, point),
    contributions: money(contributions),
    growth: money(projected - starting - contributions),
  }
}

/** Cash and Available Wealth at the last projected month. Reinvested income is part of the growth. */
export function strategyGrowth({ points, years }, investmentMix = {}) {
  const [first] = points
  const last = points.at(-1)
  const contributed = (key) => years.reduce((sum, { flow }) => sum + flow[key], 0)
  const toCash = contributed('toCash')
  // Business Equity is not wealth that can pay the Cost of Life.
  const counted = 1 - (Number(investmentMix.businessEquity?.allocation) || 0) / 100
  return {
    cash: growthSummary({
      starting: first.cash,
      projected: last.cash,
      contributions: toCash,
      point: last,
    }),
    availableWealth: growthSummary({
      starting: first.availableWealth,
      projected: last.availableWealth,
      contributions: toCash + contributed('toInvestments') * counted,
      point: last,
    }),
  }
}

/**
 * Net Worth of a point by kind. The parts add up to `point.netWorth`: `otherNetWorth` is what
 * `buildDynamicStrategy` keeps outside the recurrence (the home, other assets and other debts).
 */
export function strategyNetWorthBreakdown({ month, cash, investmentValue, balances, debt }, other) {
  return {
    cash,
    investments: money(investmentValue - balances.realEstate),
    realEstate: money(balances.realEstate + other.realEstate[month]),
    otherAssets: money(other.assets),
    liabilities: money(-debt - other.liabilities),
  }
}

/** Points of `line` in the months of `points`; `null` where it no longer has a value. */
export function alignedPoints(points, line, value) {
  return points.map(({ month }) => ({
    month,
    value: line.monthlyPoints[month] ? value(line.monthlyPoints[month]) : null,
  }))
}

/** First month the Net Worth reaches a milestone, or `null` within the viable months. */
export function findNetWorthMonth(monthlyPoints, { id, target }) {
  const reached = monthlyPoints.find(({ netWorth }) =>
    id === 'net_worth_positive' ? netWorth > 0 : netWorth >= target,
  )
  return reached?.month ?? null
}
