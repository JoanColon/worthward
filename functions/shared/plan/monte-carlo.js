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
import {
  DEFAULT_MONTE_CARLO_SEED,
  DEFAULT_MONTE_CARLO_SIMULATIONS,
  assertSimulationSettings,
  createGrowthSampler,
  createSeededRandom,
  drawsPerPeriod,
  medianPeriod,
  percentileMap,
  percentileOfSorted,
  reported,
  valueStatistics,
} from './monte-carlo-statistics.js'
import { prepareStrategy, strategyCoverage, walkStrategy } from './strategy-engine.js'
import { investmentTypeDefinitions, normalizeInvestmentVolatilities } from './what-if.js'

const COVERAGE_PERCENTILES = Object.freeze([10, 50, 90])
const CLASS_IDS = Object.freeze(investmentTypeDefinitions.map(({ id }) => id))
const DRAWS_PER_MONTH = drawsPerPeriod(CLASS_IDS.length)
const NOT_VIABLE = -Infinity

/** Nominal and present-value statistics of the sampled values of every year, one entry per year. */
function aggregateYears(valuesBySample, sampledMonths, inflationIndex) {
  return sampledMonths.map((month, index) => ({
    month,
    ...valueStatistics(valuesBySample[index], inflationIndex[month + 1]),
  }))
}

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
  assertSimulationSettings({ simulations, seed })
  assertFiniteOpening(opening)

  const prepared = prepareStrategy({ opening, assumptions, scenario })
  const { months } = prepared
  const volatilities = normalizeInvestmentVolatilities(scenario.investmentVolatilities)
  const growthFactors = createGrowthSampler(
    CLASS_IDS.map((id) => ({
      id,
      appreciationPercent: assumptions.classes[id].appreciation.value,
      volatilityPercent: volatilities[id],
      fixedFactor: prepared.classRates[id].growthFactor,
    })),
    12,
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
      medianMonth: medianPeriod(deficitMonths),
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
          medianReachedMonth: medianPeriod(reachedMonths),
        } :
      null,
  }
}
