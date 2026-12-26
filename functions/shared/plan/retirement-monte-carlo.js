/**
 * Monte Carlo simulation of a Retirement Sustainability hypothesis. Every trajectory starts from the
 * same position and runs the same yearly settlement as the deterministic projection
 * (`walkRetirement`); this module only samples the capital appreciation of each class and aggregates
 * the outcomes.
 *
 * Model: the annual appreciation factor of each class is lognormal, with the mean of its capital
 * appreciation (never the total return: dividends are income) and its volatility as standard
 * deviation. Shocks are independent across classes and years. The dividend per share, the other
 * income, the return of Cash, inflation and taxes are not random.
 *
 * Success: every expense of every year is funded. A shortfall in any year fails the trajectory
 * whatever happens later, and running out of wealth does not fail it by itself. Trajectories go on
 * after a shortfall and all of them stay in every percentage and percentile.
 */
import {
  DEFAULT_MONTE_CARLO_SEED,
  DEFAULT_MONTE_CARLO_SIMULATIONS,
  assertSimulationSettings,
  createGrowthSampler,
  createSeededRandom,
  drawsPerPeriod,
  medianPeriod,
  percentileMap,
  valueStatistics,
} from './monte-carlo-statistics.js'
import {
  MAX_RETIREMENT_YEARS,
  RETIREMENT_INVESTMENT_CLASSES,
  normalizeRetirementInputs,
  retirementInflationFactor,
  walkRetirement,
} from './retirement-engine.js'

const SHORTFALL_PERCENTILES = Object.freeze([10, 50, 90])

function requireVolatility(type, value) {
  const volatility = Number(value ?? 0)
  if (!Number.isFinite(volatility) || volatility < 0) {
    throw new RangeError(`Retirement volatility "${type}" must be a non-negative finite number`)
  }
  return volatility
}

/**
 * Runs the simulation.
 *
 * - `inputs`: those of `projectRetirement`;
 * - `volatilities`: annual volatility of each class in percent; an absent one is not random;
 * - `simulations` and `seed`: the same inputs and seed always produce the same result.
 *
 * Returns only aggregates. `years` and `fundedProbabilityByYear` have one entry per year from 0 (the
 * start of retirement) to the last one (closing balances). Percentiles are computed for each figure and
 * year on its own, so a percentile series is not a trajectory and those of the portfolio and Cash do
 * not add up to those of the total. `real` amounts are in the money of the first year of retirement.
 */
export function simulateRetirementMonteCarlo({
  inputs: rawInputs,
  volatilities = {},
  simulations = DEFAULT_MONTE_CARLO_SIMULATIONS,
  seed = DEFAULT_MONTE_CARLO_SEED,
} = {}) {
  assertSimulationSettings({ simulations, seed })
  const inputs = normalizeRetirementInputs(rawInputs)
  const { years } = inputs
  const sampleGrowth = createGrowthSampler(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => {
      const { capitalAppreciationPercent } = inputs.classes[type]
      return {
        id: type,
        appreciationPercent: capitalAppreciationPercent,
        volatilityPercent: requireVolatility(type, volatilities[type]),
        fixedFactor: 1 + capitalAppreciationPercent / 100,
      }
    }),
    1,
  )
  // Every trajectory owns the draws of the longest retirement, so changing the duration keeps its markets.
  const drawsPerRun = MAX_RETIREMENT_YEARS * drawsPerPeriod(RETIREMENT_INVESTMENT_CLASSES.length)

  const wealthByYear = Array.from({ length: years + 1 }, () => new Float64Array(simulations))
  const finalPortfolio = new Float64Array(simulations)
  const finalCash = new Float64Array(simulations)
  const firstShortfallYears = []
  const shortfallTotals = { nominal: [], real: [] }
  const newFailuresByYear = new Array(years + 1).fill(0)

  for (let run = 0; run < simulations; run += 1) {
    const random = createSeededRandom(seed, run * drawsPerRun)
    const growth = { classes: null }
    let firstShortfallYear = null
    let nominalShortfall = 0
    let realShortfall = 0
    walkRetirement(inputs, {
      growthForYear() {
        growth.classes = sampleGrowth(random)
        return growth
      },
      onYear({ year, investments, cash, funding, inflationFactor }) {
        if (year === 1) wealthByYear[0][run] = investments.opening + cash.opening
        wealthByYear[year][run] = investments.closing + cash.closing
        if (!funding.funded) {
          firstShortfallYear ??= year
          nominalShortfall += funding.shortfall
          realShortfall += funding.shortfall / inflationFactor
        }
        if (year === years) {
          finalPortfolio[run] = investments.closing
          finalCash[run] = cash.closing
        }
      },
    })
    if (firstShortfallYear == null) continue
    firstShortfallYears.push(firstShortfallYear)
    newFailuresByYear[firstShortfallYear] += 1
    shortfallTotals.nominal.push(nominalShortfall)
    shortfallTotals.real.push(realShortfall)
  }

  let funded = simulations
  const fundedProbabilityByYear = newFailuresByYear.map((failures) => {
    funded -= failures
    return funded / simulations
  })
  // The closing of a year is read in the prices of that year; the start, in those of the first one.
  const deflator = (year) => retirementInflationFactor(inputs.inflationAnnualPercent, Math.max(1, year))
  const wealth = wealthByYear.map((values, year) => ({
    year,
    ...valueStatistics(values, deflator(year)),
  }))
  const shortfallStatistics = (totals) =>
    percentileMap(Float64Array.from(totals).sort(), SHORTFALL_PERCENTILES)
  const failedCount = firstShortfallYears.length

  return {
    simulations,
    seed,
    retirementYears: years,
    fundedCount: funded,
    fundedProbability: funded / simulations,
    fundedProbabilityByYear,
    /** Trajectories with at least one shortfall. The median and the totals are only of them. */
    shortfall: {
      count: failedCount,
      probability: failedCount / simulations,
      medianFirstYear: medianPeriod(firstShortfallYears),
      total: failedCount ?
        {
            nominal: shortfallStatistics(shortfallTotals.nominal),
            real: shortfallStatistics(shortfallTotals.real),
          } :
        null,
    },
    /** Portfolio plus Cash of every year. */
    years: wealth,
    final: {
      portfolio: valueStatistics(finalPortfolio, deflator(years)),
      cash: valueStatistics(finalCash, deflator(years)),
      wealth: { nominal: wealth[years].nominal, real: wealth[years].real },
    },
  }
}
