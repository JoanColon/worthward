import { describe, expect, it } from 'vitest'
import {
  MONTE_CARLO_PERCENTILES,
  createSeededRandom,
  lognormalMonthlyParameters,
  percentileOfSorted,
  simulateMonteCarlo,
} from '../../../functions/shared/plan/monte-carlo.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import {
  findFreedomMonth,
  projectStrategy,
} from '../../../functions/shared/plan/strategy-engine.js'
import {
  defaultInvestmentVolatilities,
  investmentTypeDefinitions,
  normalizeInvestmentVolatilities,
  normalizeStrategyScenario,
} from '../../../functions/shared/plan/what-if.js'

const zeroVolatility = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 0]))
const appreciation = (values) =>
  Object.fromEntries(
    Object.entries(values).map(([id, appreciationPercent]) => [id, { appreciationPercent }]),
  )

/** Savings of 1,200 a month today, unless the options change the income or the spending. */
function options({
  opening = {},
  linked = {},
  volatilities = defaultInvestmentVolatilities,
  ...scenario
} = {}) {
  const normalized = normalizeStrategyScenario({
    id: 'test',
    allocation: { cash: 20, invest: 80, debt: 0 },
    investmentMix: { stockMarket: { allocation: 70 }, fixedIncome: { allocation: 30 } },
    investmentVolatilities: volatilities,
    horizonYears: 10,
    inflationAnnualPercent: 2,
    ...scenario,
  })
  return {
    opening: {
      ordinaryIncome: 3_700,
      costOfLife: 2_500,
      cash: 20_000,
      balances: {
        stockMarket: 80_000,
        crypto: 5_000,
        fixedIncome: 15_000,
        businessEquity: 20_000,
      },
      ...opening,
    },
    scenario: normalized,
    assumptions: resolveStrategyAssumptions({ scenario: normalized, linked }),
  }
}
/** No income to save: only the starting balances move. */
const idle = (opening = {}) => ({ ordinaryIncome: 0, costOfLife: 0, cash: 0, ...opening })
const run = (input, extra = {}) => simulateMonteCarlo({ ...input, simulations: 400, ...extra })

const loan = {
  id: 'loan',
  balance: 20_000,
  annualInterestRate: 0,
  monthlyPayment: 1_000,
  linkedPayment: 1_000,
}
const cases = [
  ['default mix', {}],
  ['no initial investments', { opening: { balances: {} } }],
  ['no savings', { opening: { ordinaryIncome: 2_500 }, ordinaryIncomeGrowthPercent: 2 }],
  ['long horizon', { horizonYears: 30 }],
  [
    'linked income, partly reinvested',
    {
      linked: {
        stockMarket: { netYieldPercent: 2.25, reinvestmentPercent: 40, taxPercent: 25 },
        cash: { modelYieldPercent: 2 },
      },
    },
  ],
  [
    'negative appreciation',
    { assumptions: appreciation({ stockMarket: -4, fixedIncome: -99, crypto: 0 }) },
  ],
  [
    'debts whose installments are saved',
    {
      opening: { debts: [loan] },
      allocation: { cash: 20, invest: 60, debt: 20 },
      freedDebtPayments: 'save',
    },
  ],
  [
    'properties with and without a model',
    {
      opening: {
        balances: { realEstate: 300_000 },
        modeledRealEstate: Array.from({ length: 121 }, (_, month) => 200_000 + month * 500),
        otherNetWorth: Array.from({ length: 121 }, (_, month) => -50_000 + month * 100),
      },
    },
  ],
]

describe('Monte Carlo: relation with the deterministic projection', () => {
  it.each(cases)('matches it exactly with zero volatility (%s)', (_name, overrides) => {
    const input = options({ ...overrides, volatilities: zeroVolatility })
    const deterministic = projectStrategy(input)
    const final = deterministic.points.at(-1)
    const target = final.freedomYears
    const result = run({ ...input, freedomTarget: target }, { simulations: 5 })

    expect(result.nonViable).toEqual({ probability: 0, medianMonth: null })
    expect(result.years.map(({ month }) => month)).toEqual(
      deterministic.points.map(({ month }) => month),
    )
    deterministic.points.forEach((point, index) => {
      const investments = result.years[index]
      const netWorth = result.netWorth.years[index]
      for (const key of ['mean', ...MONTE_CARLO_PERCENTILES.map((value) => `p${value}`)]) {
        expect(investments.nominal[key]).toBeCloseTo(point.investmentValue, 1)
        expect(investments.real[key]).toBeCloseTo(point.investmentValue / point.inflationFactor, 1)
        expect(netWorth.nominal[key]).toBeCloseTo(point.netWorth, 1)
      }
    })
    expect(result.contributions).toBeCloseTo(
      deterministic.years.reduce((sum, { flow }) => sum + flow.toInvestments, 0),
      1,
    )
    expect(result.freedom).toEqual({
      target,
      reachedProbability: 1,
      metAtEndProbability: 1,
      coverage: { p10: target, p50: target, p90: target },
      medianReachedMonth: findFreedomMonth(deterministic.monthlyPoints, target),
    })
  })

  it('matches a deterministic projection that is not viable', () => {
    // Spending grows with inflation and the income does not: the savings run out.
    const input = options({
      opening: { ordinaryIncome: 2_600 },
      ordinaryIncomeGrowthPercent: 0,
      volatilities: zeroVolatility,
    })
    const { viability } = projectStrategy(input)
    expect(viability.firstDeficitMonth).toBeGreaterThan(12)
    const result = run({ ...input, freedomTarget: 1 }, { simulations: 5 })
    expect(result.nonViable).toEqual({
      probability: 1,
      medianMonth: viability.firstDeficitMonth,
    })
    expect(result.years[1].nominal.p50).toBeGreaterThan(0)
    expect(result.years.at(-1).nominal).toMatchObject({ mean: null, p5: null, p95: null })
    // The target was met on the way, but the plan does not reach the end.
    expect(result.freedom).toMatchObject({ reachedProbability: 1, metAtEndProbability: 0 })
    expect(result.freedom.coverage.p90).toBeNull()
    expect(result.contributions).toBeNull()
    expect(result.belowCapitalProbability).toBe(1)
  })
})

describe('Monte Carlo: trajectories that stop being viable', () => {
  // The dividends of the portfolio pay part of the spending, so a bad market breaks the plan.
  const input = options({
    opening: {
      ordinaryIncome: 1_000,
      costOfLife: 2_000,
      cash: 0,
      balances: { stockMarket: 400_000 },
    },
    linked: { stockMarket: { netYieldPercent: 4, reinvestmentPercent: 0, taxPercent: 0 } },
    horizonYears: 20,
  })
  const result = run({ ...input, freedomTarget: 5 }, { simulations: 2_000 })

  it('counts them in the total and at the bottom of the percentiles', () => {
    const { probability, medianMonth } = result.nonViable
    expect(probability).toBeGreaterThan(0.1)
    expect(probability).toBeLessThan(0.9)
    expect(medianMonth).toBeGreaterThan(0)
    for (const { years } of [result, result.netWorth]) {
      const { nominal } = years.at(-1)
      expect(nominal.mean).toBeNull()
      for (const percentile of MONTE_CARLO_PERCENTILES) {
        expect(nominal[`p${percentile}`] == null).toBe(percentile / 100 < probability)
      }
    }
  })

  it('never counts them as a success at the end', () => {
    expect(result.freedom.metAtEndProbability).toBeLessThanOrEqual(1 - result.nonViable.probability)
  })

  it('does not change the draws of the following trajectories', () => {
    // The same first run, alone or followed by others, and the draws of run 1 never depend on run 0.
    const random = createSeededRandom(9)
    for (let index = 0; index < 1_440; index += 1) random()
    expect(createSeededRandom(9, 1_440)()).toBe(random())
  })
})

describe('Monte Carlo: reproducibility', () => {
  it('returns identical results for the same inputs and seed, and another sample for another', () => {
    const input = { ...options(), freedomTarget: 10 }
    expect(run(input, { seed: 42 })).toEqual(run(input, { seed: 42 }))
    expect(run(input, { seed: 1 }).years.at(-1)).not.toEqual(run(input, { seed: 2 }).years.at(-1))
  })

  it('generates uniform values in [0, 1)', () => {
    const random = createSeededRandom(7)
    let sum = 0
    let inRange = true
    for (let index = 0; index < 100_000; index += 1) {
      const value = random()
      inRange &&= value >= 0 && value < 1
      sum += value
    }
    expect(inRange).toBe(true)
    expect(sum / 100_000).toBeCloseTo(0.5, 2)
  })

  it('does not mutate its inputs', () => {
    const input = { ...options({ opening: { debts: [loan] } }), freedomTarget: 10 }
    const snapshot = structuredClone(input)
    run(input)
    expect(input).toEqual(snapshot)
  })
})

describe('Monte Carlo: statistical calibration', () => {
  it.each(investmentTypeDefinitions)(
    'reproduces the annual mean and volatility of $id',
    ({ id, returnPercent }) => {
      const volatility = id === 'crypto' ? 40 : defaultInvestmentVolatilities[id]
      const { monthlyLogMean, monthlyLogStdDev } = lognormalMonthlyParameters(
        returnPercent,
        volatility,
      )
      const random = createSeededRandom(99)
      const samples = 200_000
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
    const { nominal } = simulateMonteCarlo({
      ...options({ opening: idle({ balances: { stockMarket: 100_000 } }), horizonYears: 1 }),
      simulations: 60_000,
      seed: 5,
    }).years.at(-1)
    const { monthlyLogMean, monthlyLogStdDev } = lognormalMonthlyParameters(7, 18)
    expect(nominal.mean / 100_000).toBeCloseTo(1.07, 2)
    expect(nominal.p50 / 100_000).toBeCloseTo(Math.exp(monthlyLogMean * 12), 2)
    expect(Math.log(nominal.p90 / nominal.p10) / (2 * 1.28155)).toBeCloseTo(
      monthlyLogStdDev * Math.sqrt(12),
      2,
    )
  })

  it('draws independent shocks per asset type, so a split portfolio is less dispersed', () => {
    const spread = (balances) => {
      const { nominal } = simulateMonteCarlo({
        ...options({
          opening: idle({ balances }),
          horizonYears: 1,
          assumptions: appreciation({ stockMarket: 6, other: 6 }),
          volatilities: { stockMarket: 30, other: 30 },
        }),
        simulations: 20_000,
      }).years.at(-1)
      return nominal.p90 - nominal.p10
    }
    const ratio = spread({ stockMarket: 50_000, other: 50_000 }) / spread({ stockMarket: 100_000 })
    expect(ratio).toBeGreaterThan(0.66)
    expect(ratio).toBeLessThan(0.76)
  })

  it('interpolates percentiles of a sorted sample', () => {
    expect(percentileOfSorted([10, 20, 30, 40, 50], 50)).toBe(30)
    expect(percentileOfSorted([10, 20], 25)).toBe(12.5)
    expect(percentileOfSorted([7], 95)).toBe(7)
    // Between a run that is not viable and one that is, there is no value to report.
    expect(Number.isFinite(percentileOfSorted([-Infinity, 7], 50))).toBe(false)
    expect(percentileOfSorted([-Infinity, 7, 9], 50)).toBe(7)
  })
})

describe('Monte Carlo: distribution outputs', () => {
  it('orders every percentile in every year, nominal and real', () => {
    for (const { nominal, real } of run(options()).years) {
      for (const basis of [nominal, real]) {
        const values = MONTE_CARLO_PERCENTILES.map((percentile) => basis[`p${percentile}`])
        expect(values).toEqual([...values].sort((left, right) => left - right))
      }
    }
  })

  it('starts at the observed balances in every percentile', () => {
    const result = run(options())
    expect(result.years[0].nominal).toMatchObject({ p5: 120_000, p95: 120_000 })
    expect(result.startingInvestments).toBe(120_000)
    expect(result.netWorth.startingValue).toBe(140_000)
  })

  it('keeps balances non-negative and finite at the maximum volatility', () => {
    const volatilities = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 200]))
    for (const { nominal } of run(options({ volatilities, horizonYears: 30 })).years) {
      expect(nominal.p5).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(nominal.mean)).toBe(true)
    }
  })

  it('distinguishes mean from median under high volatility', () => {
    const { nominal } = run(
      options({ opening: idle({ balances: { crypto: 100_000 } }), volatilities: { crypto: 100 } }),
      { simulations: 5_000 },
    ).years.at(-1)
    expect(nominal.mean).toBeGreaterThan(nominal.p50 * 2)
  })

  it('carries the volatility of Real estate to Net Worth, but not to a modeled property', () => {
    const spread = (modeledRealEstate) => {
      const { netWorth } = run(
        options({
          opening: idle({ balances: { realEstate: 300_000 }, modeledRealEstate }),
          volatilities: { ...zeroVolatility, realEstate: 30 },
        }),
      )
      const { p90, p10 } = netWorth.years.at(-1).nominal
      return p90 - p10
    }
    expect(spread(null)).toBeGreaterThan(0)
    // Only 100k of the 300k is exposed to the shock.
    expect(spread(Array(121).fill(200_000))).toBeCloseTo(spread(null) / 3, 0)
    expect(spread(Array(121).fill(300_000))).toBe(0)
  })

  it('measures the risk of ending below starting balance plus contributions', () => {
    const { belowCapitalProbability } = run(
      options({ opening: idle({ balances: { stockMarket: 100_000 } }) }),
      { simulations: 3_000 },
    )
    expect(belowCapitalProbability).toBeGreaterThan(0)
    expect(belowCapitalProbability).toBeLessThan(1)
    expect(run(options({ volatilities: zeroVolatility })).belowCapitalProbability).toBe(0)
  })

  it('exposes aggregates only, one entry per year', () => {
    const result = run(options({ horizonYears: 20 }))
    expect(result.years).toHaveLength(21)
    expect(JSON.stringify(result).length).toBeLessThan(20_000)
  })
})

describe('Monte Carlo: Freedom', () => {
  it('separates reaching the target at some point from still meeting it at the end', () => {
    const { freedom } = run(
      {
        ...options({
          opening: { ordinaryIncome: 2_500, cash: 0, balances: { crypto: 200_000 } },
          horizonYears: 20,
          volatilities: { crypto: 70 },
        }),
        freedomTarget: 12,
      },
      { simulations: 3_000 },
    )
    expect(freedom.reachedProbability).toBeGreaterThan(freedom.metAtEndProbability + 0.1)
  })

  it('counts a target already met today as reached, whatever happens later', () => {
    expect(run({ ...options(), freedomTarget: 1 }).freedom).toMatchObject({
      reachedProbability: 1,
      medianReachedMonth: 0,
    })
  })

  it('excludes business equity from coverage, as the deterministic criteria do', () => {
    const { coverage } = run({
      ...options({
        opening: { ordinaryIncome: 2_500, cash: 0, balances: { businessEquity: 500_000 } },
        volatilities: { businessEquity: 90 },
      }),
      freedomTarget: 10,
    }).freedom
    expect(coverage.p10).toBe(coverage.p90)
  })

  it.each([
    ['no target', {}, null],
    ['a target of zero', {}, 0],
    ['no Cost of Life', { opening: { costOfLife: 0 } }, 10],
  ])('still simulates investments and omits Freedom with %s', (_name, overrides, freedomTarget) => {
    const result = run({ ...options(overrides), freedomTarget })
    expect(result.freedom).toBeNull()
    expect(result.years.at(-1).nominal.p50).toBeGreaterThan(0)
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
    ['cash', { cash: Infinity }],
    ['balance', { balances: { stockMarket: Infinity } }],
    ['income', { ordinaryIncome: NaN }],
    ['cost', { costOfLife: Infinity }],
  ])('rejects a non-finite %s', (_name, opening) => {
    expect(() => run(options({ opening }))).toThrow(RangeError)
  })

  it.each([0, -1, 1.5, NaN, Infinity])('rejects %s simulations', (simulations) => {
    expect(() => run(options(), { simulations })).toThrow(RangeError)
  })

  it('rejects a non-finite seed', () => {
    expect(() => run(options(), { seed: NaN })).toThrow(RangeError)
  })
})
