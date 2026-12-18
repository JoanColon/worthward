import { describe, expect, it } from 'vitest'
import {
  MONTE_CARLO_PERCENTILES,
  createSeededRandom,
  lognormalMonthlyParameters,
  percentileOfSorted,
  simulateMonteCarlo,
} from '../../../functions/shared/plan/monte-carlo.js'
import {
  calculateInflationAdjustedCoverage,
  calculateInflationFactorAtMonth,
  calculatePresentValue,
  calculateProjectedNetInvestableWealth,
  calculateStrategyNetWorthFixedValues,
  calculateStrategyNetWorthProjection,
  findCoverageTargetMonth,
  simulateAllocationStrategy,
  walkStrategyAssetPath,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  calculateInvestmentContributionScenario,
  defaultInvestmentVolatilities,
  investmentTypeDefinitions,
  normalizeInvestmentVolatilities,
  normalizeStrategyScenario,
  normalizeWhatIfConfig,
} from '../../../functions/shared/plan/what-if.js'

const zeroVolatility = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 0]))

function options({
  balances = { stockMarket: 80000, crypto: 5000, fixedIncome: 15000, businessEquity: 20000 },
  cash = 20000,
  savings = 1200,
  cost = 2500,
  volatilities = defaultInvestmentVolatilities,
  ...scenario
} = {}) {
  return {
    startingPosition: { cash, investmentBalances: balances },
    scenario: normalizeStrategyScenario({
      id: 'test',
      allocation: { cash: 20, invest: 80, debt: 0 },
      investmentMix: { stockMarket: { allocation: 70 }, fixedIncome: { allocation: 30 } },
      investmentVolatilities: volatilities,
      horizonYears: 10,
      inflationAnnualPercent: 2,
      ...scenario,
    }),
    simulatedMonthlySavings: savings,
    simulatedMonthlyCost: cost,
  }
}

const freedomContext = {
  currentNetInvestableWealth: 110000,
  currentPeriodCost: 30000,
  target: 10,
}

const run = (input, extra = {}) => simulateMonteCarlo({ ...input, simulations: 400, ...extra })

describe('Monte Carlo: relation with the deterministic projection', () => {
  it.each([
    ['default mix', {}],
    ['no initial investments', { balances: {} }],
    ['no contributions', { savings: 0 }],
    [
      'three contributed assets',
      {
        investmentMix: {
          stockMarket: { allocation: 50 },
          realEstate: { allocation: 30 },
          crypto: { allocation: 20 },
        },
      },
    ],
    ['zero returns', { investmentReturns: zeroVolatility }],
    ['long horizon', { horizonYears: 30 }],
  ])('matches it exactly with zero volatility (%s)', (_name, overrides) => {
    const input = options({ ...overrides, volatilities: zeroVolatility })
    const deterministic = simulateAllocationStrategy(input).strategy
    const result = run(input, { simulations: 25 })

    expect(result.years.map(({ month }) => month)).toEqual(
      deterministic.points.map(({ month }) => month),
    )
    result.years.forEach((year, index) => {
      const point = deterministic.points[index]
      for (const percentile of MONTE_CARLO_PERCENTILES) {
        expect(year.nominal[`p${percentile}`]).toBeCloseTo(point.investmentValue, 2)
        expect(year.real[`p${percentile}`]).toBeCloseTo(point.realInvestmentValue, 2)
      }
      expect(year.nominal.mean).toBeCloseTo(point.investmentValue, 2)
    })
    expect(result.contributions).toBe(deterministic.investmentContributions)
  })

  it('takes every trajectory through the shared monthly recurrence, growth before contributions', () => {
    const values = []
    walkStrategyAssetPath(
      {
        startingPosition: { investmentBalances: { stockMarket: 1000 } },
        allocation: { cash: 0, invest: 100, debt: 0 },
        investmentMix: { stockMarket: { allocation: 100 } },
        horizonYears: 1,
        monthlySavings: 100,
      },
      {
        growthFactorsForMonth: () => ({
          stockMarket: 2,
          realEstate: 1,
          fixedIncome: 1,
          crypto: 1,
          businessEquity: 1,
          other: 1,
        }),
        onMonth: (month, _cash, balances) => month <= 2 && values.push(balances.stockMarket),
      },
    )
    expect(values).toEqual([1000, 2100, 4300])
  })
})

describe('Monte Carlo: reproducibility', () => {
  it('returns identical results for the same inputs and seed', () => {
    const input = { ...options(), freedomContext }
    expect(run(input, { seed: 42 })).toEqual(run(input, { seed: 42 }))
  })

  it('returns a different sample for another seed', () => {
    expect(run(options(), { seed: 1 }).years.at(-1)).not.toEqual(
      run(options(), { seed: 2 }).years.at(-1),
    )
  })

  it('generates uniform values in [0, 1)', () => {
    const random = createSeededRandom(7)
    let sum = 0
    for (let index = 0; index < 100000; index += 1) {
      const value = random()
      expect(value >= 0 && value < 1).toBe(true)
      sum += value
    }
    expect(sum / 100000).toBeCloseTo(0.5, 2)
  })

  it('does not mutate its inputs', () => {
    const input = { ...options(), freedomContext }
    const snapshot = structuredClone(input)
    run(input)
    expect(input).toEqual(snapshot)
  })
})

describe('Monte Carlo: statistical calibration', () => {
  it.each(investmentTypeDefinitions)(
    'reproduces the annual mean and volatility of $id',
    ({ id, returnPercent }) => {
      // One year, one asset, no contributions: the final balance is the annual growth factor.
      const volatility = id === 'crypto' ? 40 : defaultInvestmentVolatilities[id]
      const { monthlyLogMean, monthlyLogStdDev } = lognormalMonthlyParameters(
        returnPercent,
        volatility,
      )
      const random = createSeededRandom(99)
      const samples = 200000
      let sum = 0
      let sumOfSquares = 0
      for (let sample = 0; sample < samples; sample += 1) {
        let logGrowth = 0
        for (let month = 0; month < 12; month += 1) {
          const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
          logGrowth += monthlyLogMean + monthlyLogStdDev * normal
        }
        const annualReturn = Math.exp(logGrowth) - 1
        sum += annualReturn
        sumOfSquares += annualReturn ** 2
      }
      const mean = sum / samples
      const standardDeviation = Math.sqrt(sumOfSquares / samples - mean ** 2)
      expect(mean * 100).toBeCloseTo(returnPercent, 0)
      expect((standardDeviation * 100) / volatility).toBeGreaterThan(0.97)
      expect((standardDeviation * 100) / volatility).toBeLessThan(1.03)
    },
  )

  it('calibrates the full simulation end to end', () => {
    const result = simulateMonteCarlo({
      ...options({
        balances: { stockMarket: 100000 },
        cash: 0,
        savings: 0,
        horizonYears: 1,
        inflationAnnualPercent: 0,
      }),
      simulations: 60000,
      seed: 5,
    })
    const final = result.years.at(-1).nominal
    const { monthlyLogMean, monthlyLogStdDev } = lognormalMonthlyParameters(7, 18)
    expect(final.mean / 100000).toBeCloseTo(1.07, 2)
    expect(final.p50 / 100000).toBeCloseTo(Math.exp(monthlyLogMean * 12), 2)
    expect(Math.log(final.p90 / final.p10) / (2 * 1.28155)).toBeCloseTo(
      monthlyLogStdDev * Math.sqrt(12),
      2,
    )
  })

  it('draws independent shocks per asset type, so a split portfolio is less dispersed', () => {
    const investmentReturns = { stockMarket: 6, other: 6 }
    const spread = (balances) => {
      const { nominal } = simulateMonteCarlo({
        ...options({
          balances,
          cash: 0,
          savings: 0,
          horizonYears: 1,
          investmentReturns,
          volatilities: { stockMarket: 30, other: 30 },
        }),
        simulations: 20000,
      }).years.at(-1)
      return nominal.p90 - nominal.p10
    }
    const ratio = spread({ stockMarket: 50000, other: 50000 }) / spread({ stockMarket: 100000 })
    expect(ratio).toBeGreaterThan(0.66)
    expect(ratio).toBeLessThan(0.76)
  })

  it('interpolates percentiles of a sorted sample', () => {
    expect(percentileOfSorted([10, 20, 30, 40, 50], 50)).toBe(30)
    expect(percentileOfSorted([10, 20], 25)).toBe(12.5)
    expect(percentileOfSorted([7], 95)).toBe(7)
  })
})

describe('Monte Carlo: distribution outputs', () => {
  it('orders every percentile in every year, nominal and real', () => {
    for (const year of run(options()).years) {
      for (const basis of [year.nominal, year.real]) {
        const values = MONTE_CARLO_PERCENTILES.map((percentile) => basis[`p${percentile}`])
        expect(values).toEqual([...values].sort((left, right) => left - right))
      }
    }
  })

  it('includes month zero with the observed investment balance in every percentile', () => {
    const [first] = run(options()).years
    expect(first.month).toBe(0)
    expect(first.nominal.p5).toBe(120000)
    expect(first.nominal.p95).toBe(120000)
  })

  it('keeps balances non-negative and finite at the maximum volatility', () => {
    const volatilities = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 200]))
    for (const year of run(options({ volatilities, horizonYears: 30, savings: 0 })).years) {
      expect(year.nominal.p5).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(year.nominal.mean)).toBe(true)
    }
  })

  it('distinguishes mean from median under high volatility', () => {
    const final = run(
      options({ balances: { crypto: 100000 }, savings: 0, volatilities: { crypto: 100 } }),
      { simulations: 5000 },
    ).years.at(-1).nominal
    expect(final.mean).toBeGreaterThan(final.p50 * 2)
  })

  it('simulates an asset that receives no new contributions but has a starting balance', () => {
    const { nominal } = run(
      options({
        balances: { crypto: 50000 },
        savings: 1000,
        investmentMix: { stockMarket: { allocation: 100 } },
        volatilities: { ...zeroVolatility, crypto: 60 },
      }),
    ).years.at(-1)
    expect(nominal.p90).toBeGreaterThan(nominal.p10)
  })

  it('starts from zero and grows from contributions when there are no initial investments', () => {
    const result = run(options({ balances: {} }))
    expect(result.startingInvestments).toBe(0)
    expect(result.years[0].nominal.p95).toBe(0)
    expect(result.years.at(-1).nominal.p50).toBeGreaterThan(0)
  })

  it('stays at zero with neither investments nor contributions', () => {
    const result = run(options({ balances: {}, savings: 0 }))
    expect(result.years.every(({ nominal }) => nominal.p95 === 0)).toBe(true)
    expect(result.belowCapitalProbability).toBe(0)
  })

  it('reports zero contributions when monthly savings are zero', () => {
    expect(run(options({ savings: 0 })).contributions).toBe(0)
  })

  it('converts every statistic to present value with the deterministic inflation factor', () => {
    for (const year of run(options({ inflationAnnualPercent: 4 })).years) {
      const factor = calculateInflationFactorAtMonth(4, year.month)
      for (const percentile of MONTE_CARLO_PERCENTILES) {
        expect(year.real[`p${percentile}`]).toBeCloseTo(
          calculatePresentValue(year.nominal[`p${percentile}`], factor),
          1,
        )
      }
    }
  })

  it('measures the risk of ending below starting balance plus contributions', () => {
    const risky = run(options({ savings: 0 }), { simulations: 3000 })
    expect(risky.belowCapitalProbability).toBeGreaterThan(0)
    expect(risky.belowCapitalProbability).toBeLessThan(1)
    expect(run(options({ volatilities: zeroVolatility })).belowCapitalProbability).toBe(0)
  })

  it('exposes aggregates only, one entry per year', () => {
    const result = run(options({ horizonYears: 20 }))
    expect(result.years).toHaveLength(21)
    expect(JSON.stringify(result).length).toBeLessThan(15000)
  })
})

describe('Monte Carlo: invalid parameters', () => {
  it.each([NaN, Infinity, -5, 201, null, undefined, '', 'abc', true, {}])(
    'falls back to the default volatility for %s',
    (value) => {
      expect(normalizeInvestmentVolatilities({ stockMarket: value }).stockMarket).toBe(18)
    },
  )

  it('keeps explicit zero and the range limits', () => {
    expect(
      normalizeInvestmentVolatilities({ stockMarket: 0, crypto: 200, other: '12.5' }),
    ).toMatchObject({ stockMarket: 0, crypto: 200, other: 12.5 })
  })

  it.each([
    ['starting cash', { cash: Infinity }],
    ['a starting balance', { balances: { stockMarket: Infinity } }],
    ['monthly savings', { savings: Infinity }],
    ['monthly cost', { cost: Infinity }],
  ])('rejects a non-finite %s', (_name, overrides) => {
    expect(() => run(options(overrides))).toThrow(RangeError)
  })

  it.each([0, -1, 1.5, NaN, Infinity])('rejects %s simulations', (simulations) => {
    expect(() => run(options(), { simulations })).toThrow(RangeError)
  })

  it('rejects a non-finite seed', () => {
    expect(() => run(options(), { seed: NaN })).toThrow(RangeError)
  })
})

describe('Monte Carlo: Freedom', () => {
  function deterministicFreedom(input, context) {
    const { monthlyPoints } = simulateAllocationStrategy(input).strategy
    const wealth = {
      currentNetInvestableWealth: context.currentNetInvestableWealth,
      currentGrossInvestableWealth: monthlyPoints[0].cash + monthlyPoints[0].investableValue,
    }
    const final = monthlyPoints.at(-1)
    return {
      reachedMonth: findCoverageTargetMonth({
        ...wealth,
        monthlyPoints,
        liabilityReductions: context.liabilityReductions,
        currentPeriodCost: context.currentPeriodCost,
        annualInflationPercent: input.scenario.inflationAnnualPercent,
        target: context.target,
      }),
      coverage: calculateInflationAdjustedCoverage({
        projectedValue: calculateProjectedNetInvestableWealth({
          ...wealth,
          projectedGrossInvestableWealth: final.cash + final.investableValue,
          liabilityReduction: context.liabilityReductions?.at(-1),
        }),
        currentPeriodCost: context.currentPeriodCost,
        annualInflationPercent: input.scenario.inflationAnnualPercent,
        month: final.month,
      }),
    }
  }

  it.each([4, 7, 10, 15, 25])(
    'matches the deterministic engine with zero volatility (target %i years)',
    (target) => {
      const input = options({ volatilities: zeroVolatility, horizonYears: 20 })
      const context = { ...freedomContext, target }
      const expected = deterministicFreedom(input, context)
      const { freedom } = run({ ...input, freedomContext: context }, { simulations: 10 })
      const reached = expected.reachedMonth != null

      expect(freedom.reachedProbability).toBe(reached ? 1 : 0)
      expect(freedom.medianReachedMonth).toBe(expected.reachedMonth)
      expect(freedom.metAtEndProbability).toBe(expected.coverage >= target ? 1 : 0)
      expect(freedom.coverage).toEqual({
        p10: expected.coverage,
        p50: expected.coverage,
        p90: expected.coverage,
      })
    },
  )

  it('matches the deterministic engine when counted liabilities are repaid', () => {
    const input = options({ volatilities: zeroVolatility, horizonYears: 20 })
    const months = 240
    const liabilityReductions = Array.from({ length: months + 1 }, (_, month) =>
      Math.min(60000, month * 500),
    )
    const context = { ...freedomContext, target: 10, liabilityReductions }
    const expected = deterministicFreedom(input, context)
    const without = deterministicFreedom(input, { ...context, liabilityReductions: undefined })
    const { freedom } = run({ ...input, freedomContext: context }, { simulations: 10 })

    expect(expected.coverage).toBeGreaterThan(without.coverage)
    expect(freedom.medianReachedMonth).toBe(expected.reachedMonth)
    expect(freedom.coverage.p50).toBe(expected.coverage)
  })

  it('matches the deterministic engine when the repaid installments are saved', () => {
    const input = {
      ...options({ volatilities: zeroVolatility, horizonYears: 10 }),
      debts: [{ id: 'loan', balance: 20_000, annualInterestRate: 0, monthlyPayment: 1_000 }],
    }
    input.scenario = {
      ...input.scenario,
      allocation: { cash: 20, invest: 60, debt: 20 },
      freedDebtPayments: 'save',
    }
    const context = { ...freedomContext, target: 8, currentPeriodCost: 30_000 }
    const { strategy, monthlyCosts, debtPlan } = simulateAllocationStrategy(input)
    expect(debtPlan.allPaidMonth).not.toBeNull()
    expect(monthlyCosts.at(-1)).toBeLessThan(monthlyCosts[0])
    const first = strategy.monthlyPoints[0]
    const wealth = {
      currentNetInvestableWealth: context.currentNetInvestableWealth,
      currentGrossInvestableWealth: first.cash + first.investableValue,
    }
    const final = strategy.monthlyPoints.at(-1)
    const coverage = calculateInflationAdjustedCoverage({
      projectedValue: calculateProjectedNetInvestableWealth({
        ...wealth,
        projectedGrossInvestableWealth: final.cash + final.investableValue,
      }),
      currentPeriodCost: monthlyCosts.at(-1) * 12,
      annualInflationPercent: input.scenario.inflationAnnualPercent,
      month: final.month,
    })
    const reachedMonth = findCoverageTargetMonth({
      ...wealth,
      monthlyPoints: strategy.monthlyPoints,
      periodCosts: monthlyCosts.map((cost) => cost * 12),
      currentPeriodCost: context.currentPeriodCost,
      annualInflationPercent: input.scenario.inflationAnnualPercent,
      target: context.target,
    })

    const { freedom } = run({ ...input, freedomContext: context }, { simulations: 10 })
    expect(freedom.coverage.p50).toBe(coverage)
    expect(freedom.medianReachedMonth).toBe(reachedMonth)
  })

  it('separates reaching the target at some point from still meeting it at the end', () => {
    const { freedom } = run(
      {
        ...options({
          balances: { crypto: 200000 },
          cash: 0,
          savings: 0,
          horizonYears: 20,
          volatilities: { crypto: 70 },
        }),
        freedomContext: {
          currentNetInvestableWealth: 200000,
          currentPeriodCost: 30000,
          target: 12,
        },
      },
      { simulations: 3000 },
    )
    expect(freedom.reachedProbability).toBeGreaterThan(freedom.metAtEndProbability + 0.1)
  })

  it('counts a target already met today as reached, whatever happens later', () => {
    const { freedom } = run({
      ...options(),
      freedomContext: { ...freedomContext, target: 1 },
    })
    expect(freedom.reachedProbability).toBe(1)
    expect(freedom.medianReachedMonth).toBe(0)
  })

  it('keeps probabilities within 0 and 1 and coverage percentiles ordered', () => {
    for (const target of [1, 5, 10, 25, 500]) {
      const { freedom } = run({ ...options(), freedomContext: { ...freedomContext, target } })
      for (const probability of [freedom.reachedProbability, freedom.metAtEndProbability]) {
        expect(probability).toBeGreaterThanOrEqual(0)
        expect(probability).toBeLessThanOrEqual(1)
      }
      expect(freedom.metAtEndProbability).toBeLessThanOrEqual(freedom.reachedProbability)
      expect(freedom.coverage.p10).toBeLessThanOrEqual(freedom.coverage.p50)
      expect(freedom.coverage.p50).toBeLessThanOrEqual(freedom.coverage.p90)
    }
  })

  it('excludes business equity from coverage, as the deterministic criteria do', () => {
    const input = options({
      balances: { businessEquity: 500000 },
      cash: 0,
      savings: 0,
      volatilities: { businessEquity: 90 },
    })
    const { freedom } = run({ ...input, freedomContext })
    expect(freedom.coverage.p10).toBe(freedom.coverage.p90)
  })

  it.each([
    ['no context', null],
    ['no Cost of Life', { ...freedomContext, currentPeriodCost: 0 }],
    ['no target', { ...freedomContext, target: 0 }],
  ])('still simulates investments and omits Freedom with %s', (_name, context) => {
    const result = run({ ...options(), freedomContext: context })
    expect(result.freedom).toBeNull()
    expect(result.years.at(-1).nominal.p50).toBeGreaterThan(0)
  })
})

describe('Monte Carlo: scenario contract', () => {
  it('fills default volatilities for scenarios saved before the field existed', () => {
    const legacy = normalizeStrategyScenario({
      id: 'old',
      name: 'Old',
      allocation: { cash: 20, invest: 60, debt: 20 },
      investmentReturns: { stockMarket: 9 },
    })
    expect(legacy.investmentVolatilities).toEqual({
      stockMarket: 18,
      realEstate: 15,
      fixedIncome: 6,
      crypto: 60,
      businessEquity: 25,
      other: 15,
    })
    expect(legacy.investmentReturns.stockMarket).toBe(9)
  })

  it('keeps volatilities independent from the investment mix', () => {
    const scenario = normalizeStrategyScenario({
      id: 'mix',
      investmentMix: { stockMarket: { allocation: 100 } },
      investmentVolatilities: { crypto: 33 },
    })
    expect(scenario.investmentMix).toEqual({ stockMarket: { allocation: 100 } })
    expect(scenario.investmentVolatilities.crypto).toBe(33)
  })

  it('does not change the deterministic projection', () => {
    expect(simulateAllocationStrategy(options({ volatilities: { stockMarket: 190 } }))).toEqual(
      simulateAllocationStrategy(options({ volatilities: zeroVolatility })),
    )
  })

  it('does not change What If inputs or results', () => {
    const config = (volatility) =>
      normalizeWhatIfConfig({
        discretionaryReductionPercent: 25,
        extraMonthlySavings: 150,
        scenarios: [{ id: 'a', investmentVolatilities: { stockMarket: volatility } }],
      })
    const whatIf = ({
      discretionaryReductionPercent,
      extraMonthlySavings,
      discretionaryExpenseIds,
    }) => ({
      discretionaryReductionPercent,
      extraMonthlySavings,
      discretionaryExpenseIds,
    })
    expect(whatIf(config(0))).toEqual(whatIf(config(200)))
    expect(calculateInvestmentContributionScenario({ monthlyContribution: 100 })).toEqual(
      calculateInvestmentContributionScenario({
        monthlyContribution: 100,
        annualReturnPercent: 7,
      }),
    )
  })
})

describe('Monte Carlo: investment properties with a valuation model', () => {
  const modeled = {
    id: 'flat',
    subcategoryId: 'rental_property',
    currentValue: 200_000,
    model: {
      schemaVersion: 2,
      purchasePrice: 200_000,
      purchaseDate: '2026-01-01',
      annualAppreciationRate: 3,
    },
  }
  const input = (volatilities) => ({
    ...options({
      volatilities,
      balances: { stockMarket: 50_000, realEstate: 300_000 },
      investmentReturns: { realEstate: 8 },
    }),
    asOfDate: '2026-01-01',
    startingPosition: {
      cash: 20_000,
      investmentBalances: { stockMarket: 50_000, realEstate: 300_000 },
      modeledRealEstate: [modeled],
    },
  })

  it('matches the deterministic projection exactly with zero volatility', () => {
    const base = input(zeroVolatility)
    const deterministic = simulateAllocationStrategy(base).strategy
    const result = run(base, { simulations: 10 })
    result.years.forEach((year, index) => {
      expect(year.nominal.p50).toBeCloseTo(deterministic.points[index].investmentValue, 2)
    })
  })

  it('keeps the modeled property deterministic while the rest of Real estate varies', () => {
    const volatile = { ...zeroVolatility, realEstate: 30 }
    const result = run(input(volatile))
    const last = result.years.at(-1).nominal
    // Only 100k of the 300k is exposed to the shock: the spread is far below an all-random case.
    const allRandom = run({
      ...input(volatile),
      startingPosition: { ...input(volatile).startingPosition, modeledRealEstate: [] },
    }).years.at(-1).nominal
    expect(last.p90 - last.p10).toBeGreaterThan(0)
    expect(last.p90 - last.p10).toBeLessThan(allRandom.p90 - allRandom.p10)
  })
})

describe('Monte Carlo: Net Worth', () => {
  const netWorthInputs = {
    currentAssets: 400000,
    currentLiabilities: 150000,
    currentRealEstate: 200000,
    currentNetWorth: 250000,
  }

  function netWorthContext(input) {
    const strategy = simulateAllocationStrategy(input).strategy
    const monthlyPoints = strategy.monthlyPoints
    const { points } = calculateStrategyNetWorthProjection({
      ...netWorthInputs,
      strategy: { ...strategy, points: monthlyPoints },
    })
    return {
      deterministic: calculateStrategyNetWorthProjection({ ...netWorthInputs, strategy }).points,
      context: {
        fixedValues: calculateStrategyNetWorthFixedValues({
          netWorthPoints: points,
          strategyPoints: monthlyPoints,
        }),
      },
    }
  }

  const input = (volatilities) =>
    options({
      volatilities,
      balances: { stockMarket: 80000, realEstate: 30000, fixedIncome: 15000 },
      investmentMix: {
        stockMarket: { allocation: 50 },
        realEstate: { allocation: 30 },
        fixedIncome: { allocation: 20 },
      },
    })

  it('is null without a Net Worth context', () => {
    expect(run(input(zeroVolatility), { simulations: 5 }).netWorth).toBeNull()
  })

  it('matches the deterministic Net Worth exactly with zero volatility', () => {
    const base = input(zeroVolatility)
    const { deterministic, context } = netWorthContext(base)
    const result = run(base, { simulations: 25, netWorthContext: context })

    expect(result.netWorth.years.map(({ month }) => month)).toEqual(
      deterministic.map(({ month }) => month),
    )
    // Deterministic points round each component before summing: allow a cent of difference.
    result.netWorth.years.forEach((year, index) => {
      for (const percentile of MONTE_CARLO_PERCENTILES) {
        expect(year.nominal[`p${percentile}`]).toBeCloseTo(deterministic[index].value, 1)
      }
      expect(year.nominal.mean).toBeCloseTo(deterministic[index].value, 1)
    })
    expect(result.netWorth.startingValue).toBeCloseTo(deterministic[0].value, 1)
  })

  it('only spreads the investment part: it orders percentiles and shares the investment shocks', () => {
    const base = input(defaultInvestmentVolatilities)
    const { context } = netWorthContext(base)
    const result = run(base, { netWorthContext: context })
    const last = result.years.at(-1).nominal
    const lastNetWorth = result.netWorth.years.at(-1).nominal

    expect(lastNetWorth.p10).toBeLessThan(lastNetWorth.p50)
    expect(lastNetWorth.p50).toBeLessThan(lastNetWorth.p90)
    // Same trajectories: the Net Worth spread equals the spread of investments outside Real estate,
    // which cannot exceed the spread of all investments by more than the real estate share.
    expect(lastNetWorth.p90 - lastNetWorth.p10).toBeGreaterThan(0)
    expect(lastNetWorth.p90 - lastNetWorth.p10).toBeLessThanOrEqual(last.p90 - last.p10 + 1)
  })

  it('does not change the investment results nor the Freedom results', () => {
    const base = input(defaultInvestmentVolatilities)
    const { context } = netWorthContext(base)
    const without = run(base, { freedomContext })
    const withNetWorth = run(base, { freedomContext, netWorthContext: context })
    const { netWorth, ...rest } = withNetWorth

    expect(netWorth).not.toBeNull()
    expect(rest).toEqual((({ netWorth: _omit, ...others }) => others)(without))
  })

  it('rejects a context that does not cover every month', () => {
    expect(() =>
      run(input(zeroVolatility), { netWorthContext: { fixedValues: [1, 2, 3] } }),
    ).toThrow(RangeError)
  })
})
