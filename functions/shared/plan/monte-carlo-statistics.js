/**
 * Statistics shared by the Monte Carlo simulations of Your Strategy (`monte-carlo.js`) and Retirement
 * Sustainability (`retirement-monte-carlo.js`): the seeded generator, the lognormal model of capital
 * appreciation and the aggregation of the outcomes. It knows nothing about the financial rules.
 */
import { roundMoneyOrZero as money } from '../core/money.js'

export const DEFAULT_MONTE_CARLO_SIMULATIONS = 10000
export const DEFAULT_MONTE_CARLO_SEED = 20260101
const MAX_MONTE_CARLO_SIMULATIONS = 100000

export const MONTE_CARLO_PERCENTILES = Object.freeze([5, 10, 25, 50, 75, 90, 95])
const SEED_STEP = 0x6d2b79f5

export function assertSimulationSettings({ simulations, seed }) {
  if (!Number.isInteger(simulations) || simulations < 1 || simulations > MAX_MONTE_CARLO_SIMULATIONS) {
    throw new RangeError('Monte Carlo simulations must be a positive integer')
  }
  if (!Number.isFinite(seed)) throw new RangeError('Monte Carlo seed must be a finite number')
}

/**
 * Converts the mean and standard deviation of a simple annual return (both in percent) into the mean
 * and standard deviation of the log return of one of the `periodsPerYear` periods. The independent
 * periods of a year compound back to a growth factor with expectation `1 + r` and standard deviation
 * `sigma`.
 */
export function lognormalParameters(annualReturnPercent, annualVolatilityPercent, periodsPerYear) {
  const r = annualReturnPercent / 100
  const sigma = annualVolatilityPercent / 100
  const logVariance = Math.log1p((sigma / (1 + r)) ** 2)
  return {
    logMean: (Math.log1p(r) - logVariance / 2) / periodsPerYear,
    logStdDev: Math.sqrt(logVariance / periodsPerYear),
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

/** Uniform draws one period takes: two for every pair of classes. */
export const drawsPerPeriod = (classCount) => Math.ceil(classCount / 2) * 2

/**
 * Builds the sampler of the appreciation factors of a period. `classes` lists `{ id,
 * appreciationPercent, volatilityPercent, fixedFactor }`, with the annual mean and volatility and the
 * deterministic factor of the period, which a class without volatility keeps.
 *
 * One shock is drawn for every class in a fixed order, including classes without volatility or
 * balance, so editing one assumption does not reshuffle the random numbers of the others.
 * Correlations could be introduced by transforming `shocks` before they are applied. The returned
 * object is reused by every call.
 */
export function createGrowthSampler(classes, periodsPerYear) {
  const samplers = classes.map(({ id, appreciationPercent, volatilityPercent, fixedFactor }) => ({
    id,
    fixedFactor: volatilityPercent === 0 ? fixedFactor : null,
    ...lognormalParameters(appreciationPercent, volatilityPercent, periodsPerYear),
  }))
  const shocks = new Float64Array(samplers.length)
  const factors = {}
  return function growthFactors(random) {
    fillStandardNormals(random, shocks)
    for (let index = 0; index < samplers.length; index += 1) {
      const { id, fixedFactor, logMean, logStdDev } = samplers[index]
      factors[id] = fixedFactor ?? Math.exp(logMean + logStdDev * shocks[index])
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
  if (lower === position) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

/** `null` where the percentile falls among trajectories that have no value (`-Infinity`). */
export const reported = (value) => (Number.isFinite(value) ? money(value) : null)

export function percentileMap(sorted, percentiles, factor = 1) {
  return Object.fromEntries(
    percentiles.map((percentile) => [
      `p${percentile}`,
      reported(percentileOfSorted(sorted, percentile) / factor),
    ]),
  )
}

/**
 * Nominal and real statistics of one value of every trajectory; the inflation is not random, so the
 * same factor deflates all of them. Sorts `values` (a typed array) in place.
 */
export function valueStatistics(values, inflationFactor) {
  const sorted = values.sort()
  let sum = 0
  for (const value of sorted) sum += value
  const mean = sum / sorted.length
  return {
    nominal: { mean: reported(mean), ...percentileMap(sorted, MONTE_CARLO_PERCENTILES) },
    real: {
      mean: reported(mean / inflationFactor),
      ...percentileMap(sorted, MONTE_CARLO_PERCENTILES, inflationFactor),
    },
  }
}

/** Median of a list of periods (months or years) as a whole one; `null` without any. */
export const medianPeriod = (periods) =>
  periods.length ?
    Math.round(
        percentileOfSorted(
          periods.sort((left, right) => left - right),
          50,
        ),
      ) :
    null
