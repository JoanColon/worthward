/**
 * Monte Carlo simulation of a Your Strategy scenario. Every trajectory runs the same monthly
 * recurrence as the deterministic projection (`walkStrategy`), so its income, savings, debts and
 * viability follow its own balances; this module only samples the capital appreciation of each class
 * and aggregates the outcomes.
 *
 * Model: each class follows an independent lognormal process whose simple annual appreciation has the
 * mean of the scenario and the standard deviation `investmentVolatilities[type]`. Shocks are
 * independent across classes and months. Yields, taxes, inflation, Cash and the properties with their
 * own valuation model are not random.
 *
 * A trajectory that stops being viable has no value afterwards: it stays in the total, at the bottom of
 * the percentiles, and never counts as a success at the end of the horizon.
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import { prepareStrategy, strategyCoverage, walkStrategy } from './strategy-engine.js'
import { investmentTypeDefinitions, normalizeInvestmentVolatilities } from './what-if.js'

export const DEFAULT_MONTE_CARLO_SIMULATIONS = 10000
export const DEFAULT_MONTE_CARLO_SEED = 20260101
const MAX_MONTE_CARLO_SIMULATIONS = 100000

export const MONTE_CARLO_PERCENTILES = Object.freeze([5, 10, 25, 50, 75, 90, 95])
const COVERAGE_PERCENTILES = Object.freeze([10, 50, 90])
const CLASS_IDS = Object.freeze(investmentTypeDefinitions.map(({ id }) => id))
const NOT_VIABLE = -Infinity
const SEED_STEP = 0x6d2b79f5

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

/** Seeded uniform generator in [0, 1) (mulberry32), optionally starting `skip` draws ahead. */
export function createSeededRandom(seed, skip = 0) {
  let state = (seed + Math.imul(skip, SEED_STEP)) >>> 0
  return function random() {
    state = (state + SEED_STEP) >>> 0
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
 * Builds the sampler of the monthly appreciation factors. One shock is drawn for every class in a
 * fixed order, including classes without volatility or balance, so editing one assumption does not
 * reshuffle the random numbers of the others. Correlations could be introduced by transforming
 * `shocks` before they are applied. A class without volatility keeps the deterministic factor.
 */
function createGrowthSampler(assumptions, classRates, volatilities) {
  const classes = CLASS_IDS.map((id) => ({
    id,
    fixedFactor: volatilities[id] === 0 ? classRates[id].growthFactor : null,
    ...lognormalMonthlyParameters(assumptions.classes[id].appreciation.value, volatilities[id]),
  }))
  const shocks = new Float64Array(classes.length)
  const factors = {}
  return function growthFactors(random) {
    fillStandardNormals(random, shocks)
    for (let index = 0; index < classes.length; index += 1) {
      const { id, fixedFactor, monthlyLogMean, monthlyLogStdDev } = classes[index]
      factors[id] = fixedFactor ?? Math.exp(monthlyLogMean + monthlyLogStdDev * shocks[index])
    }
    return factors
  }
}

/** Uniform draws a month takes: two for every pair of classes. */
const DRAWS_PER_MONTH = Math.ceil(CLASS_IDS.length / 2) * 2

/** Linearly interpolated percentile (0-100) of an ascending numeric array. */
export function percentileOfSorted(sorted, percentile) {
  if (!sorted.length) return 0
  const position = ((sorted.length - 1) * percentile) / 100
  const lower = Math.floor(position)
  const upper = Math.min(sorted.length - 1, lower + 1)
  if (lower === position) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

/** `null` where the percentile falls among the trajectories that are no longer viable. */
const reported = (value) => (Number.isFinite(value) ? money(value) : null)

function percentileMap(sorted, percentiles, factor = 1) {
  return Object.fromEntries(
    percentiles.map((percentile) => [
      `p${percentile}`,
      reported(percentileOfSorted(sorted, percentile) / factor),
    ]),
  )
}

/** Nominal and present-value statistics of the sampled values of every year, one entry per year. */
function aggregateYears(valuesBySample, sampledMonths, inflationIndex) {
  return sampledMonths.map((month, index) => {
    const sorted = valuesBySample[index].sort()
    const inflationFactor = inflationIndex[month + 1]
    let sum = 0
    for (const value of sorted) sum += value
    const mean = sum / sorted.length
    return {
      month,
      nominal: { mean: reported(mean), ...percentileMap(sorted, MONTE_CARLO_PERCENTILES) },
      real: {
        mean: reported(mean / inflationFactor),
        ...percentileMap(sorted, MONTE_CARLO_PERCENTILES, inflationFactor),
      },
    }
  })
}

const medianMonth = (months) =>
  months.length ?
    Math.round(
        percentileOfSorted(
          months.sort((left, right) => left - right),
          50,
        ),
      ) :
    null

function assertFiniteOpening({ cash, balances, ordinaryIncome, unlinkedIncome, costOfLife }) {
  const values = { cash, ...balances, ordinaryIncome, unlinkedIncome, costOfLife }
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isFinite(Number(value ?? 0))) {
      throw new RangeError(`Monte Carlo input "${name}" must be a finite number`)
    }
  }
}

/**
 * Runs the simulation. Accepts the options of `projectStrategy` (`opening`, `assumptions`,
 * `scenario`), plus:
 *
 * - `freedomTarget`: years of Cost of Life to reach. Freedom metrics are omitted without it or without
 *   a Cost of Life;
 * - `simulations` and `seed`: the same inputs and seed always produce the same result.
 *
 * Returns only aggregates; trajectories are never exposed. Percentiles are computed year by year, so a
 * percentile series is not a path any single trajectory followed. Probabilities are fractions of all
 * the trajectories, viable or not.
 */
export function simulateMonteCarlo({
  opening = {},
  assumptions,
  scenario = {},
  freedomTarget = null,
  simulations = DEFAULT_MONTE_CARLO_SIMULATIONS,
  seed = DEFAULT_MONTE_CARLO_SEED,
} = {}) {
  if (!Number.isInteger(simulations) || simulations < 1 || simulations > MAX_MONTE_CARLO_SIMULATIONS) {
    throw new RangeError('Monte Carlo simulations must be a positive integer')
  }
  if (!Number.isFinite(seed)) throw new RangeError('Monte Carlo seed must be a finite number')
  assertFiniteOpening(opening)

  const prepared = prepareStrategy({ opening, assumptions, scenario })
  const { months } = prepared
  const growthFactors = createGrowthSampler(
    assumptions,
    prepared.classRates,
    normalizeInvestmentVolatilities(scenario.investmentVolatilities),
  )
  const sampledMonths = []
  for (let month = 0; month <= months; month += 1) {
    if (month % 12 === 0 || month === months) sampledMonths.push(month)
  }
  const samples = () => sampledMonths.map(() => new Float64Array(simulations).fill(NOT_VIABLE))
  const investments = samples()
  const netWorth = samples()
  const hasFreedom = Number(freedomTarget) > 0 && Number(opening.costOfLife) > 0
  const coverages = new Float64Array(simulations).fill(NOT_VIABLE)
  const contributions = new Float64Array(simulations).fill(NOT_VIABLE)
  const reachedMonths = []
  const deficitMonths = []
  let metAtEndCount = 0
  let belowCapitalCount = 0

  for (let run = 0; run < simulations; run += 1) {
    // Every trajectory has its own draws, so one that stops early does not change the next ones.
    const random = createSeededRandom(seed, run * months * DRAWS_PER_MONTH)
    let sample = 0
    let contributed = 0
    let reached = false
    const { viability } = walkStrategy(prepared, {
      growthFactorsForMonth: () => growthFactors(random),
      onMonth(state) {
        const { month, balances, flow } = state
        if (flow) contributed += flow.toInvestments
        if (month === sampledMonths[sample]) {
          let total = 0
          for (const id of CLASS_IDS) total += balances[id]
          investments[sample][run] = total
          netWorth[sample][run] = state.netWorth
          sample += 1
        }
        if (!hasFreedom || (reached && month < months)) return
        const years = money(strategyCoverage(state).freedomYears)
        if (!reached && years >= freedomTarget) {
          reached = true
          reachedMonths.push(month)
        }
        if (month === months) {
          coverages[run] = years
          if (years >= freedomTarget) metAtEndCount += 1
        }
      },
    })
    if (viability.firstDeficitMonth != null) {
      deficitMonths.push(viability.firstDeficitMonth)
      belowCapitalCount += 1
      continue
    }
    contributions[run] = contributed
    if (money(investments.at(-1)[run]) < money(investments[0][run] + contributed)) {
      belowCapitalCount += 1
    }
  }

  return {
    simulations,
    seed,
    months,
    /** Trajectories whose savings turn negative before the horizon, and the median month it happens. */
    nonViable: {
      probability: deficitMonths.length / simulations,
      medianMonth: medianMonth(deficitMonths),
    },
    startingInvestments: money(investments[0][0]),
    /** Median of the savings each trajectory invests: they depend on its own income. */
    contributions: reported(percentileOfSorted(contributions.sort(), 50)),
    belowCapitalProbability: belowCapitalCount / simulations,
    years: aggregateYears(investments, sampledMonths, prepared.inflationIndex),
    netWorth: {
      startingValue: money(netWorth[0][0]),
      years: aggregateYears(netWorth, sampledMonths, prepared.inflationIndex),
    },
    freedom: hasFreedom ?
      {
          target: freedomTarget,
          reachedProbability: reachedMonths.length / simulations,
          metAtEndProbability: metAtEndCount / simulations,
          coverage: percentileMap(coverages.sort(), COVERAGE_PERCENTILES),
          medianReachedMonth: medianMonth(reachedMonths),
        } :
      null,
  }
}
