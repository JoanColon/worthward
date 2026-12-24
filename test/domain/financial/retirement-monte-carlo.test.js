import { describe, expect, it } from 'vitest'
import {
  deriveStreamSeed,
  simulateRetirementMonteCarlo,
} from '../../../functions/shared/plan/retirement-monte-carlo.js'
import {
  buildRetirementStart,
  retirementGrowthFactors,
} from '../../../functions/shared/plan/retirement-start.js'
import {
  constantGrowthFactors,
  projectRetirement,
} from '../../../functions/shared/plan/retirement-withdrawals.js'
import { simulateAllocationStrategy } from '../../../functions/shared/plan/strategy-simulation.js'
import {
  defaultInvestmentVolatilities,
  investmentTypeDefinitions,
  normalizeStrategyScenario,
} from '../../../functions/shared/plan/what-if.js'

const zeroVolatility = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 0]))

function strategy({ volatilities = defaultInvestmentVolatilities } = {}) {
  return {
    startingPosition: {
      cash: 20000,
      investmentBalances: { stockMarket: 80000, fixedIncome: 15000, businessEquity: 20000 },
    },
    scenario: normalizeStrategyScenario({
      id: 'test',
      allocation: { cash: 20, invest: 80, debt: 0 },
      investmentMix: { stockMarket: { allocation: 70 }, fixedIncome: { allocation: 30 } },
      investmentVolatilities: volatilities,
      horizonYears: 10,
      inflationAnnualPercent: 2,
    }),
    simulatedMonthlySavings: 1200,
    simulatedMonthlyCost: 2500,
  }
}

const retirementInputs = {
  annualCostAtRetirement: 9000,
  annualOtherIncomeAtRetirement: 0,
  strategy: 'fixed',
  withdrawalRatePercent: 4,
  inflationAnnualPercent: 2,
  years: 30,
}

const run = (overrides = {}, retirementOverrides = {}, volatilities) =>
  simulateRetirementMonteCarlo({
    ...strategy({ volatilities }),
    retirement: {
      month: 24,
      inputs: { ...retirementInputs, ...retirementOverrides.inputs },
      balances: retirementOverrides.balances ?? null,
    },
    simulations: 300,
    ...overrides,
  })

describe('retirement Monte Carlo', () => {
  it('reproduces the deterministic retirement when nothing is random', () => {
    const input = strategy({ volatilities: zeroVolatility })
    const simulation = simulateAllocationStrategy({
      ...input,
      scenario: { ...input.scenario, horizonYears: 5 },
    })
    const start = buildRetirementStart(simulation.strategy.monthlyPoints[24])
    const deterministic = projectRetirement(
      { ...retirementInputs, balances: start.balances },
      {
        growthFactorsForYear: constantGrowthFactors(
          retirementGrowthFactors({
            investmentReturns: input.scenario.investmentReturns,
            cashAnnualReturnPercent: input.scenario.cashAnnualReturnPercent,
          }),
        ),
      },
    )

    const result = run({}, {}, zeroVolatility)

    expect(result.successProbability).toBe(deterministic.summary.firstGapYear == null ? 1 : 0)
    expect(result.startingPortfolio.p50).toBeCloseTo(start.startingPortfolio, 0)
    expect(result.startingPortfolio.p10).toBe(result.startingPortfolio.p90)
    expect(result.closingPortfolio.p50).toBeCloseTo(deterministic.summary.closingPortfolio, 0)
    expect(result.meanYearsFunded).toBe(deterministic.summary.yearsFullyFunded)
  })

  it('is reproducible and depends on the seed', () => {
    expect(run()).toEqual(run())
    expect(run({ seed: 7 }).closingPortfolio).not.toEqual(run({ seed: 8 }).closingPortfolio)
  })

  it('gives every trajectory its own streams, so retirement parameters keep the accumulation', () => {
    const short = run({}, { inputs: { years: 20 } })
    const long = run({}, { inputs: { years: 40 } })

    expect(long.startingPortfolio).toEqual(short.startingPortfolio)
    // The same draws serve the first years, so more years can only add gaps.
    expect(long.successProbability).toBeLessThanOrEqual(short.successProbability)
    expect(long.gapProbabilityByYear.slice(0, 20)).toEqual(short.gapProbabilityByYear)
  })

  it('keeps stream seeds distinct per trajectory and stream', () => {
    const seeds = new Set()
    for (let runIndex = 0; runIndex < 2000; runIndex += 1) {
      for (const stream of [0, 1]) seeds.add(deriveStreamSeed(20260101, runIndex, stream))
    }
    expect(seeds.size).toBe(4000)
  })

  it('lowers the success probability when the withdrawal rate rises', () => {
    const safe = run({}, { inputs: { withdrawalRatePercent: 2, annualCostAtRetirement: 1 } })
    const risky = run({}, { inputs: { withdrawalRatePercent: 8, annualCostAtRetirement: 9000 } })

    expect(risky.successProbability).toBeLessThan(safe.successProbability)
  })

  it('reports coherent aggregates', () => {
    const result = run()

    expect(result.successProbability).toBeGreaterThanOrEqual(0)
    expect(result.successProbability).toBeLessThanOrEqual(1)
    expect(result.gapProbabilityByYear).toHaveLength(30)
    expect(result.gapProbabilityByYear.at(-1)).toBeCloseTo(1 - result.successProbability, 10)
    expect(result.gapProbabilityByYear).toEqual(
      [...result.gapProbabilityByYear].sort((a, b) => a - b),
    )
    expect(result.portfolio).toHaveLength(31)
    expect(result.portfolio[0].year).toBe(1)
    expect(result.portfolio.at(-1).p50).toBe(result.closingPortfolio.p50)
    expect(result.closingPortfolio.p10).toBeLessThanOrEqual(result.closingPortfolio.p90)
    expect(result.linkedPortfolio).toBe(true)
  })

  it('uses a fixed portfolio when the user sets it', () => {
    const result = run({}, { balances: { cash: 100000, stockMarket: 400000 } })

    expect(result.linkedPortfolio).toBe(false)
    expect(result.startingPortfolio).toBeNull()
    expect(result.portfolio[0].p50).toBe(500000)
  })

  it('retires today without accumulating', () => {
    const result = run({ retirement: { month: 0, inputs: retirementInputs, balances: null } })
    // 20,000 cash + 95,000 (80,000 + 15,000) Freedom investments (business equity excluded).
    expect(result.startingPortfolio.p50).toBe(115000)
  })

  it('rejects invalid options', () => {
    expect(() => run({ simulations: 0 })).toThrow(RangeError)
    expect(() => run({ seed: Number.NaN })).toThrow(RangeError)
    expect(() =>
      run({ retirement: { month: -1, inputs: retirementInputs, balances: null } }),
    ).toThrow(RangeError)
    expect(() => run({}, { inputs: { years: 0 } })).toThrow(RangeError)
  })
})
