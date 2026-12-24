/**
 * Monte Carlo of a whole Your Strategy cycle: accumulation until retirement and the withdrawals
 * that follow. Every trajectory runs the canonical accumulation walk (`walkStrategyAssetPath`) to the
 * retirement month and then the canonical yearly settlement (`retirementYearStep`); this module only
 * supplies the random growth factors and aggregates the outcomes.
 *
 * Randomness: each trajectory owns two independent seeded streams, one for the accumulation months
 * and one for the retirement years. A trajectory therefore never depends on how many draws another
 * one consumed, and changing the retirement parameters leaves the accumulation draws untouched, so
 * two runs with the same seed are comparable.
 *
 * Success: a trajectory succeeds when the available income covers the Cost of Life in every year of
 * retirement (the same `funded` rule as the deterministic projection).
 */
import { roundMoneyOrZero as money } from '../core/money.js'
import {
  assertFiniteInputs,
  createGrowthSampler,
  createSeededRandom,
  DEFAULT_MONTE_CARLO_SEED,
  DEFAULT_MONTE_CARLO_SIMULATIONS,
  percentileMap,
} from './monte-carlo.js'
import {
  normalizeRetirementInputs,
  RETIREMENT_ASSET_CLASSES,
  RETIREMENT_FUNDING_TOLERANCE,
  retirementYearStep,
} from './retirement-withdrawals.js'
import { retirementGrowthFactors } from './retirement-start.js'
import { resolveStrategyPathInputs, walkStrategyAssetPath } from './strategy-simulation.js'
import { normalizeInvestmentVolatilities } from './what-if.js'

const MAX_RETIREMENT_MONTE_CARLO_SIMULATIONS = 100000
const PORTFOLIO_PERCENTILES = Object.freeze([10, 25, 50, 75, 90])
const CLOSING_PERCENTILES = Object.freeze([10, 50, 90])
const INVESTMENT_CLASSES = RETIREMENT_ASSET_CLASSES.filter((type) => type !== 'cash')

/** Seed of stream `stream` of trajectory `run`: a well mixed 32-bit value (murmur3 finalizer). */
export function deriveStreamSeed(seed, run, stream) {
  let value = (seed + Math.imul(run * 2 + stream + 1, 0x9e3779b9)) >>> 0
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b)
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
  return (value ^ (value >>> 16)) >>> 0
}

/**
 * Runs the simulation. Accepts the options of `simulateAllocationStrategy` (the accumulation) plus:
 *
 * - `retirement.month`: month of the projection in which retirement starts (0 = today).
 * - `retirement.inputs`: `{ annualCostAtRetirement, annualOtherIncomeAtRetirement, strategy,
 *   withdrawalRatePercent, inflationAnnualPercent, years }` as in `projectRetirement`. The cost is
 *   deterministic, so a linked cost is the projected one.
 * - `retirement.balances`: the starting balances when the portfolio is fixed by the user; `null`
 *   makes every trajectory retire with the portfolio its own accumulation produced.
 * - `simulations` and `seed`: the same inputs and seed always produce the same result.
 *
 * Returns aggregates only. Amounts are nominal, in the money of each year. Probabilities are
 * fractions between 0 and 1.
 */
export function simulateRetirementMonteCarlo({
  retirement,
  simulations = DEFAULT_MONTE_CARLO_SIMULATIONS,
  seed = DEFAULT_MONTE_CARLO_SEED,
  ...strategyOptions
} = {}) {
  if (
    !Number.isInteger(simulations) ||
    simulations < 1 ||
    simulations > MAX_RETIREMENT_MONTE_CARLO_SIMULATIONS
  ) {
    throw new RangeError('Monte Carlo simulations must be a positive integer')
  }
  if (!Number.isFinite(seed)) throw new RangeError('Monte Carlo seed must be a finite number')
  const month = retirement?.month
  if (!Number.isInteger(month) || month < 0) {
    throw new RangeError('Retirement month must be a non-negative integer')
  }

  const inputs = resolveStrategyPathInputs({
    ...strategyOptions,
    // The accumulation only needs to reach the retirement month.
    scenario: {
      ...strategyOptions.scenario,
      horizonYears: Math.max(1, Math.ceil(month / 12)),
    },
  })
  assertFiniteInputs(inputs)
  const volatilities = normalizeInvestmentVolatilities(
    strategyOptions.scenario?.investmentVolatilities,
  )
  const fixedBalances = retirement.balances ?? null
  const template = normalizeRetirementInputs({
    ...retirement.inputs,
    balances: fixedBalances ?? {},
  })
  const years = template.years
  const cashFactor = retirementGrowthFactors({
    investmentReturns: inputs.investmentReturns,
    cashAnnualReturnPercent: inputs.cashAnnualReturnPercent,
  }).cash

  const portfolioByYear = Array.from({ length: years + 1 }, () => new Float64Array(simulations))
  const closing = new Float64Array(simulations)
  const starting = fixedBalances ? null : new Float64Array(simulations)
  const gapByYear = new Float64Array(years)
  const failedFirstGaps = []
  let successCount = 0
  let depletedCount = 0
  let fundedYearsTotal = 0

  const annualFactors = { cash: cashFactor }
  const monthlyBalances = {}

  for (let run = 0; run < simulations; run += 1) {
    let balances = fixedBalances ? { ...template.balances } : null
    if (!balances) {
      const accumulationRandom = createSeededRandom(deriveStreamSeed(seed, run, 0))
      walkStrategyAssetPath(inputs, {
        growthFactorsForMonth: createGrowthSampler(inputs, volatilities, accumulationRandom),
        onMonth(currentMonth, cash, assets) {
          if (currentMonth !== month) return
          monthlyBalances.cash = cash
          for (const type of INVESTMENT_CLASSES) monthlyBalances[type] = assets[type] ?? 0
        },
      })
      balances = { ...monthlyBalances }
    }
    const startingPortfolio = RETIREMENT_ASSET_CLASSES.reduce((sum, type) => sum + balances[type], 0)
    if (starting) starting[run] = startingPortfolio
    const runInputs = { ...template, balances, startingPortfolio }

    const retirementSampler = createGrowthSampler(
      inputs,
      volatilities,
      createSeededRandom(deriveStreamSeed(seed, run, 1)),
    )
    portfolioByYear[0][run] = startingPortfolio
    let firstGap = null
    let fundedYears = 0
    for (let year = 1; year <= years; year += 1) {
      // Twelve monthly shocks compound into the growth of the year, as in the accumulation.
      for (const type of INVESTMENT_CLASSES) annualFactors[type] = 1
      for (let step = 0; step < 12; step += 1) {
        const factors = retirementSampler()
        for (const type of INVESTMENT_CLASSES) annualFactors[type] *= factors[type]
      }
      const row = retirementYearStep({
        inputs: runInputs,
        year,
        openingBalances: balances,
        growthFactors: annualFactors,
      })
      if (row.funded) fundedYears += 1
      else if (firstGap == null) firstGap = year
      balances = row.closingBalances
      portfolioByYear[year][run] = row.closingPortfolio
    }
    const closingPortfolio = portfolioByYear[years][run]
    closing[run] = closingPortfolio
    if (closingPortfolio <= RETIREMENT_FUNDING_TOLERANCE) depletedCount += 1
    fundedYearsTotal += fundedYears
    if (firstGap == null) successCount += 1
    else {
      failedFirstGaps.push(firstGap)
      gapByYear[firstGap - 1] += 1
    }
  }

  failedFirstGaps.sort((left, right) => left - right)
  let accumulated = 0
  const gapProbabilityByYear = Array.from(gapByYear, (count) => {
    accumulated += count
    return accumulated / simulations
  })

  return {
    simulations,
    seed,
    retirementMonth: month,
    years,
    linkedPortfolio: !fixedBalances,
    successProbability: successCount / simulations,
    meanYearsFunded: fundedYearsTotal / simulations,
    depletedProbability: depletedCount / simulations,
    // Share of trajectories that have already had a funding gap by the end of each year.
    gapProbabilityByYear,
    medianFirstGapYear: failedFirstGaps.length ?
      failedFirstGaps[Math.floor((failedFirstGaps.length - 1) / 2)] :
      null,
    startingPortfolio: starting ? percentileMap(starting.sort(), CLOSING_PERCENTILES) : null,
    closingPortfolio: percentileMap(closing.sort(), CLOSING_PERCENTILES),
    // Percentiles of the portfolio at the start of each year; the last entry is the final closing.
    portfolio: portfolioByYear.map((values, index) => ({
      year: index + 1,
      ...percentileMap(values.sort(), PORTFOLIO_PERCENTILES),
      mean: money(values.reduce((sum, value) => sum + value, 0) / simulations),
    })),
  }
}
