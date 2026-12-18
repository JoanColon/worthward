/**
 * Monte Carlo simulation of a Your Strategy scenario. Every trajectory runs the same monthly
 * recurrence as the deterministic projection (`walkStrategyAssetPath`) and is evaluated with the
 * same Freedom functions; this module only supplies random investment growth factors and
 * aggregates the outcomes.
 *
 * Model: each investment type follows an independent multi-period lognormal process calibrated so
 * that its simple annual return has mean `investmentReturns[type]` and standard deviation
 * `investmentVolatilities[type]`. Shocks are independent across types and months. Cash growth,
 * inflation and contributions are deterministic.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import { normalizeAnnualPercent } from '../core/rates.js'
import {
  calculateInflationAdjustedCoverage,
  calculateInflationFactorAtMonth,
  calculatePresentValue,
  calculateProjectedNetInvestableWealth,
  deterministicInvestmentGrowthFactor,
  findCoverageTargetMonth,
  strategyMonthlyCosts,
  resolveStrategyPathInputs,
  sumFreedomInvestableBalances,
  walkStrategyAssetPath,
} from './strategy-simulation.js'
import {
  defaultInvestmentReturns,
  investmentTypeDefinitions,
  normalizeInvestmentVolatilities,
} from './what-if.js'

export const DEFAULT_MONTE_CARLO_SIMULATIONS = 10000
export const DEFAULT_MONTE_CARLO_SEED = 20260101
const MAX_MONTE_CARLO_SIMULATIONS = 100000

export const MONTE_CARLO_PERCENTILES = Object.freeze([5, 10, 25, 50, 75, 90, 95])
const COVERAGE_PERCENTILES = Object.freeze([10, 50, 90])

/**
 * Converts the mean and standard deviation of a simple annual return (both in percent) into the
 * mean and standard deviation of the monthly log return. Twelve independent months compound back
 * to an annual growth factor with expectation `1 + r` and standard deviation `sigma`.
 */
export function lognormalMonthlyParameters(annualReturnPercent, annualVolatilityPercent) {
  const r = annualReturnPercent / 100
  const sigma = annualVolatilityPercent / 100
  const logVariance = Math.log1p((sigma / (1 + r)) ** 2)
  return {
    monthlyLogMean: (Math.log1p(r) - logVariance / 2) / 12,
    monthlyLogStdDev: Math.sqrt(logVariance / 12),
  }
}

/** Seeded uniform generator in [0, 1) (mulberry32). */
export function createSeededRandom(seed) {
  let state = seed >>> 0
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Fills `target` with independent standard normal draws (Box-Muller). */
function fillStandardNormals(random, target) {
  for (let index = 0; index < target.length; index += 2) {
    const radius = Math.sqrt(-2 * Math.log(1 - random()))
    const angle = 2 * Math.PI * random()
    target[index] = radius * Math.cos(angle)
    if (index + 1 < target.length) target[index + 1] = radius * Math.sin(angle)
  }
}

/**
 * Builds the per-month growth factor sampler. One shock is drawn for every investment type in a
 * fixed order, including types without volatility or balance, so editing one assumption does not
 * reshuffle the random numbers of the others. Correlations between types can later be introduced
 * by transforming `shocks` (for example with a Cholesky factor) before they are applied.
 */
function createGrowthSampler(inputs, volatilities, random) {
  const assets = investmentTypeDefinitions.map(({ id }) => {
    // Same interpretation of the stored return as the deterministic engine.
    const annualReturn = normalizeAnnualPercent(
      Number(inputs.investmentReturns[id] ?? defaultInvestmentReturns[id]),
      0,
    )
    return {
      id,
      fixedFactor:
        volatilities[id] === 0 ?
          deterministicInvestmentGrowthFactor(id, inputs.investmentReturns) :
          null,
      ...lognormalMonthlyParameters(annualReturn, volatilities[id]),
    }
  })
  const shocks = new Float64Array(assets.length)
  const factors = {}
  return function growthFactorsForMonth() {
    fillStandardNormals(random, shocks)
    for (let index = 0; index < assets.length; index += 1) {
      const { id, fixedFactor, monthlyLogMean, monthlyLogStdDev } = assets[index]
      factors[id] = fixedFactor ?? Math.exp(monthlyLogMean + monthlyLogStdDev * shocks[index])
    }
    return factors
  }
}

/** Linearly interpolated percentile (0-100) of an ascending numeric array. */
export function percentileOfSorted(sorted, percentile) {
  if (!sorted.length) return 0
  const position = ((sorted.length - 1) * percentile) / 100
  const lower = Math.floor(position)
  const upper = Math.min(sorted.length - 1, lower + 1)
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

function percentileMap(sorted, percentiles) {
  return Object.fromEntries(
    percentiles.map((percentile) => [`p${percentile}`, money(percentileOfSorted(sorted, percentile))]),
  )
}

function sumBalances(balances) {
  let total = 0
  for (const type of Object.keys(balances)) total += balances[type]
  return total
}

/** Nominal and present-value statistics of the sampled values of every year, one entry per year. */
function aggregateYears(valuesBySample, sampledMonths, inflationAnnualPercent) {
  return sampledMonths.map((month, index) => {
    const sorted = valuesBySample[index].sort()
    const inflationFactor = calculateInflationFactorAtMonth(inflationAnnualPercent, month)
    let sum = 0
    for (const value of sorted) sum += value
    const mean = sum / sorted.length
    // Present values are taken before rounding, as in the deterministic projection points.
    return {
      month,
      nominal: { mean: money(mean), ...percentileMap(sorted, MONTE_CARLO_PERCENTILES) },
      real: {
        mean: calculatePresentValue(mean, inflationFactor),
        ...Object.fromEntries(
          MONTE_CARLO_PERCENTILES.map((percentile) => [
            `p${percentile}`,
            calculatePresentValue(percentileOfSorted(sorted, percentile), inflationFactor),
          ]),
        ),
      },
    }
  })
}

function assertFiniteInputs(inputs) {
  const values = {
    cash: inputs.startingPosition?.cash ?? 0,
    ...inputs.startingPosition?.investmentBalances,
    monthlySavings: inputs.monthlySavings,
    monthlyCost: inputs.monthlyCost,
    cashAnnualReturnPercent: inputs.cashAnnualReturnPercent,
    inflationAnnualPercent: inputs.inflationAnnualPercent,
    horizonYears: inputs.horizonYears,
  }
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isFinite(Number(value))) {
      throw new RangeError(`Monte Carlo input "${name}" must be a finite number`)
    }
  }
}

/**
 * Runs the simulation. Accepts the same options as `simulateAllocationStrategy`, plus:
 *
 * - `freedomContext`: `{ currentNetInvestableWealth, currentPeriodCost, target, liabilityReductions }` as used by the
 *   deterministic Freedom outcome. Freedom metrics are omitted without a positive cost and target.
 * - `netWorthContext`: `{ fixedValues }` from `calculateStrategyNetWorthFixedValues` over the
 *   monthly points of the deterministic projection. Adds the Net Worth distribution; without it
 *   `netWorth` is null.
 * - `simulations` and `seed`: the same inputs and seed always produce the same result.
 *
 * Returns only aggregates; trajectories are never exposed. Percentiles are computed on the total
 * investment value of each trajectory, year by year, so a percentile series is not a path any
 * single trajectory followed. Probabilities are fractions between 0 and 1.
 */
export function simulateMonteCarlo({
  freedomContext = null,
  netWorthContext = null,
  simulations = DEFAULT_MONTE_CARLO_SIMULATIONS,
  seed = DEFAULT_MONTE_CARLO_SEED,
  ...strategyOptions
} = {}) {
  if (!Number.isInteger(simulations) || simulations < 1 || simulations > MAX_MONTE_CARLO_SIMULATIONS) {
    throw new RangeError('Monte Carlo simulations must be a positive integer')
  }
  if (!Number.isFinite(seed)) throw new RangeError('Monte Carlo seed must be a finite number')

  const inputs = resolveStrategyPathInputs(strategyOptions)
  assertFiniteInputs(inputs)
  const volatilities = normalizeInvestmentVolatilities(
    strategyOptions.scenario?.investmentVolatilities,
  )
  const months = Math.max(1, Math.round(Number(inputs.horizonYears) * 12))
  const sampledMonths = []
  for (let month = 0; month <= months; month += 1) {
    if (month % 12 === 0 || month === months) sampledMonths.push(month)
  }
  const valuesBySample = sampledMonths.map(() => new Float64Array(simulations))
  const netWorthFixed = netWorthContext?.fixedValues
  if (netWorthFixed && (netWorthFixed.length < months + 1 || !netWorthFixed.every(Number.isFinite))) {
    throw new RangeError('Monte Carlo netWorthContext must cover every month with finite values')
  }
  const netWorthValues = netWorthFixed ?
    sampledMonths.map(() => new Float64Array(simulations)) :
    null
  let netWorthStart = 0

  const hasFreedom =
    Number(freedomContext?.currentPeriodCost) > 0 &&
    Number(freedomContext?.target) > 0 &&
    Number.isFinite(Number(freedomContext?.currentNetInvestableWealth))
  // Reused by every trajectory: the canonical Freedom functions read rounded monthly points.
  const freedomPoints = hasFreedom ?
    Array.from({ length: months + 1 }, (_, month) => ({ month, cash: 0, investableValue: 0 })) :
    null
  // Cost of Life changes when the scenario saves the installments of repaid debts; it is the same
  // in every trajectory because the debt plan is deterministic.
  const periodCosts = inputs.freedInstallments ?
    strategyMonthlyCosts({
        monthlyCost: inputs.monthlyCost,
        freedInstallments: inputs.freedInstallments,
        months,
      }).map((cost) => cost * 12) :
    []
  const coverages = hasFreedom ? new Float64Array(simulations) : null
  const reachedMonths = []
  let reachedCount = 0
  let metAtEndCount = 0
  let belowCapitalCount = 0
  let startingInvestments = 0
  let contributions = 0

  const growthFactorsForMonth = createGrowthSampler(
    inputs,
    volatilities,
    createSeededRandom(seed),
  )

  for (let run = 0; run < simulations; run += 1) {
    let sample = 0
    const path = walkStrategyAssetPath(inputs, {
      growthFactorsForMonth,
      onMonth(month, cash, balances) {
        if (month === sampledMonths[sample]) {
          const total = sumBalances(balances)
          if (month === 0) startingInvestments = money(total)
          valuesBySample[sample][run] = total
          if (netWorthValues) {
            const value = netWorthFixed[month] + total - (balances.realEstate || 0)
            netWorthValues[sample][run] = value
            if (month === 0) netWorthStart = value
          }
          sample += 1
        }
        if (freedomPoints) {
          freedomPoints[month].cash = money(cash)
          freedomPoints[month].investableValue = money(sumFreedomInvestableBalances(balances))
        }
      },
    })
    contributions = money(path.investmentContributions)
    if (money(valuesBySample.at(-1)[run]) < money(startingInvestments + contributions)) {
      belowCapitalCount += 1
    }

    if (freedomPoints) {
      const wealth = {
        currentNetInvestableWealth: freedomContext.currentNetInvestableWealth,
        currentGrossInvestableWealth: freedomPoints[0].cash + freedomPoints[0].investableValue,
      }
      const liabilityReductions = freedomContext.liabilityReductions || []
      const reachedMonth = findCoverageTargetMonth({
        ...wealth,
        monthlyPoints: freedomPoints,
        liabilityReductions,
        periodCosts,
        currentPeriodCost: freedomContext.currentPeriodCost,
        annualInflationPercent: inputs.inflationAnnualPercent,
        target: freedomContext.target,
      })
      if (reachedMonth != null) {
        reachedCount += 1
        reachedMonths.push(reachedMonth)
      }
      const finalPoint = freedomPoints[months]
      const coverage = calculateInflationAdjustedCoverage({
        projectedValue: calculateProjectedNetInvestableWealth({
          ...wealth,
          projectedGrossInvestableWealth: finalPoint.cash + finalPoint.investableValue,
          liabilityReduction: liabilityReductions[months],
        }),
        currentPeriodCost: periodCosts[months] ?? freedomContext.currentPeriodCost,
        annualInflationPercent: inputs.inflationAnnualPercent,
        month: months,
      })
      coverages[run] = coverage
      if (coverage >= freedomContext.target) metAtEndCount += 1
    }
  }

  return {
    simulations,
    seed,
    months,
    startingInvestments,
    contributions,
    belowCapitalProbability: belowCapitalCount / simulations,
    years: aggregateYears(valuesBySample, sampledMonths, inputs.inflationAnnualPercent),
    netWorth: netWorthValues ?
      {
          startingValue: money(netWorthStart),
          years: aggregateYears(netWorthValues, sampledMonths, inputs.inflationAnnualPercent),
        } :
      null,
    freedom: hasFreedom ?
      {
          target: freedomContext.target,
          reachedProbability: reachedCount / simulations,
          metAtEndProbability: metAtEndCount / simulations,
          coverage: percentileMap(coverages.sort(), COVERAGE_PERCENTILES),
          medianReachedMonth: reachedMonths.length ?
            Math.round(
                percentileOfSorted(
                  reachedMonths.sort((left, right) => left - right),
                  50,
                ),
              ) :
            null,
        } :
      null,
  }
}
