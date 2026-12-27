import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MONTE_CARLO_PERCENTILES,
  createGrowthSampler,
  createSeededRandom,
  lognormalParameters,
} from '../../../functions/shared/plan/monte-carlo-statistics.js'
import { projectRetirement } from '../../../functions/shared/plan/retirement-engine.js'
import { simulateRetirementMonteCarlo } from '../../../functions/shared/plan/retirement-monte-carlo.js'

const pension = (amount, extra = {}) => ({
  id: `pension-${extra.startYear ?? 'always'}`,
  type: 'pension',
  amount,
  baseYear: 2040,
  growthPercent: 0,
  ...extra,
})
const inputs = (overrides = {}) => ({
  startYear: 2040,
  years: 30,
  inflationAnnualPercent: 2,
  classes: {},
  cash: { value: 0, returnPercent: 0 },
  recurringCostAtStart: 0,
  incomeSources: [],
  ...overrides,
})
/** A retirement in which everything happens: sales, taxes, cash, debts, a late pension, surplus. */
const rich = (overrides = {}) =>
  inputs({
    classes: {
      stockMarket: {
        value: 500_000,
        costBasis: 300_000,
        capitalAppreciationPercent: 4,
        dividendGrowthPercent: 3,
        dividendAtStart: 12_000,
      },
      fixedIncome: { value: 150_000, costBasis: 160_000, capitalAppreciationPercent: 1.5 },
      crypto: { value: 30_000, costBasis: 10_000, capitalAppreciationPercent: 8 },
    },
    cash: { value: 60_000, returnPercent: 1.5 },
    recurringCostAtStart: 42_000,
    debtPayments: [6_000, 6_000, 6_000],
    incomeSources: [pension(18_000, { startYear: 2047, growthPercent: 2 })],
    capitalGainsTaxPercent: 25,
    targetWithdrawalRatePercent: 4,
    ...overrides,
  })
const volatilities = { stockMarket: 18, fixedIncome: 6, crypto: 60 }
const run = (raw, extra = {}) =>
  simulateRetirementMonteCarlo({ inputs: raw, volatilities, simulations: 2_000, ...extra })
const PERCENTILE_KEYS = MONTE_CARLO_PERCENTILES.map((value) => `p${value}`)

describe('Retirement Monte Carlo: relation with the deterministic projection', () => {
  it.each([
    ['funded', rich()],
    ['with shortfalls', rich({ recurringCostAtStart: 70_000 })],
    ['surplus to the portfolio', rich({ surplusDestination: 'portfolio' })],
    ['negative return of cash', rich({ cash: { value: 60_000, returnPercent: -2 } })],
  ])('matches it exactly with zero volatility (%s)', (_name, raw) => {
    const { years, summary } = projectRetirement(raw)
    const result = run(raw, { volatilities: {}, simulations: 3 })
    const cents = (value) => Math.round(value * 100) / 100

    years.forEach(({ year, investments, cash, closingInflationFactor, funding }) => {
      const wealth = investments.closing + cash.closing
      for (const key of ['mean', ...PERCENTILE_KEYS]) {
        expect(result.years[year].nominal[key]).toBeCloseTo(cents(wealth), 2)
        expect(result.years[year].real[key]).toBeCloseTo(cents(wealth / closingInflationFactor), 2)
      }
      const fundedSoFar = years.slice(0, year).every((row) => row.funding.funded)
      expect(result.fundedProbabilityByYear[year]).toBe(fundedSoFar ? 1 : 0)
      if (!funding.funded) expect(result.fundedProbability).toBe(0)
    })
    expect(result.final.portfolio.nominal.p50).toBeCloseTo(summary.finalInvestmentPortfolio, 2)
    expect(result.final.cash.nominal.p50).toBeCloseTo(summary.finalCashReserve, 2)
    expect(result.shortfall.medianFirstYear).toBe(summary.firstGapYear)
    expect(result.shortfall.total?.nominal.p50 ?? 0).toBeCloseTo(summary.totalFundingShortfall, 2)
  })

  it('reads every balance in the prices of its date, and changes nothing else', () => {
    const idle = inputs({ inflationAnnualPercent: 10, cash: { value: 1_000 }, years: 30 })
    const { years } = projectRetirement(idle)
    const result = run(idle, { simulations: 2 })
    for (const year of [0, 1, 2, 30]) {
      expect(result.years[year].nominal.p50).toBe(1_000)
      expect(result.years[year].real.p50).toBeCloseTo(1_000 / 1.1 ** year, 2)
    }
    // The flows of a year keep the prices of that year.
    expect(years.map(({ inflationFactor }) => inflationFactor).slice(0, 2)).toEqual([1, 1.1])
    expect(years[0].closingInflationFactor).toBeCloseTo(1.1, 10)
    // A shortfall is a flow: the one of the first year is worth the same in both bases.
    const { shortfall } = run(inputs({ years: 1, recurringCostAtStart: 500 }), { simulations: 2 })
    expect(shortfall.total.real.p50).toBe(shortfall.total.nominal.p50)
  })

  it('starts every trajectory from the same position', () => {
    const [start] = run(rich()).years
    for (const key of PERCENTILE_KEYS) expect(start.nominal[key]).toBe(740_000)
    expect(start.real).toEqual(start.nominal)
  })
})

describe('Retirement Monte Carlo: success', () => {
  it('is certain when the pensions pay everything, without any wealth', () => {
    const result = run(
      inputs({
        recurringCostAtStart: 20_000,
        incomeSources: [pension(20_000, { growthPercent: 2 })],
      }),
    )
    expect(result.fundedProbability).toBe(1)
    expect(result.shortfall).toEqual({
      count: 0,
      probability: 0,
      medianFirstYear: null,
      total: null,
    })
    expect(result.final.wealth.nominal.p95).toBe(0)
  })

  it('is impossible when no trajectory can pay the first year', () => {
    const result = run(
      rich({ classes: { stockMarket: { value: 5_000 } }, cash: { value: 0 }, incomeSources: [] }),
    )
    expect(result.fundedProbability).toBe(0)
    expect(result.fundedProbabilityByYear).toEqual([1, ...Array(30).fill(0)])
    expect(result.shortfall).toMatchObject({ probability: 1, medianFirstYear: 1 })
  })

  it('does not forgive a temporary shortfall that income later recovers', () => {
    const result = run(
      inputs({
        years: 5,
        inflationAnnualPercent: 0,
        recurringCostAtStart: 10_000,
        cash: { value: 10_000, returnPercent: 0 },
        // Only the second year has no money; afterwards there is a surplus.
        incomeSources: [pension(50_000, { startYear: 2042 })],
      }),
    )
    expect(result.final.cash.nominal.p5).toBe(120_000)
    expect(result.fundedProbabilityByYear).toEqual([1, 1, 0, 0, 0, 0])
    expect(result.shortfall).toMatchObject({ probability: 1, medianFirstYear: 2 })
    expect(result.shortfall.total.nominal.p50).toBe(10_000)
  })

  it('reports a cumulative curve that never rises and ends at the success probability', () => {
    const result = run(rich())
    const curve = result.fundedProbabilityByYear
    expect(curve).toHaveLength(31)
    expect(curve[0]).toBe(1)
    curve.slice(1).forEach((value, index) => expect(value).toBeLessThanOrEqual(curve[index]))
    expect(curve.at(-1)).toBe(result.fundedProbability)
    expect(result.fundedProbability).toBeGreaterThan(0)
    expect(result.fundedProbability).toBeLessThan(1)
    expect(result.fundedCount + result.shortfall.count).toBe(result.simulations)
  })
})

describe('Retirement Monte Carlo: every trajectory follows the retirement rules', () => {
  // The sampled markets, walked with the engine to read what the aggregates do not expose.
  const appreciation = { stockMarket: 4, fixedIncome: 1.5, crypto: 8, other: 0 }
  const sample = createGrowthSampler(
    Object.entries(appreciation).map(([id, appreciationPercent]) => ({
      id,
      appreciationPercent,
      volatilityPercent: volatilities[id] ?? 0,
      fixedFactor: 1 + appreciationPercent / 100,
    })),
    1,
  )
  const random = createSeededRandom(7)
  const trajectories = Array.from({ length: 200 }, () =>
    projectRetirement(rich({ recurringCostAtStart: 55_000 }), {
      growthForYear: () => ({ classes: { ...sample(random) } }),
    }),
  )

  it('reconciles income, expenses, sales, taxes and wealth, and never holds a negative balance', () => {
    let depleted = 0
    for (const { years } of trajectories) {
      for (const { investments, cash, income, expenses, funding } of years) {
        expect(
          funding.incomeUsed + investments.netWithdrawals + cash.used + funding.shortfall,
        ).toBeCloseTo(expenses.total, 4)
        expect(investments.withdrawals - investments.capitalGainsTax).toBeCloseTo(
          investments.netWithdrawals,
          4,
        )
        expect(investments.closing).toBeCloseTo(
          investments.opening -
            investments.withdrawals +
            investments.capitalAppreciation +
            investments.surplusInvested,
          4,
        )
        // The interest is income: the balance only moves by what is used and what is left over.
        expect(cash.closing).toBeCloseTo(cash.opening - cash.used + cash.surplusAdded, 4)
        expect(income.cashInterest).toBeCloseTo(cash.opening * 0.015, 6)
        expect(investments.closing).toBeGreaterThanOrEqual(0)
        expect(cash.closing).toBeGreaterThanOrEqual(0)
      }
      if (years.at(-1).investments.closing + years.at(-1).cash.closing < 0.01) depleted += 1
    }
    expect(depleted).toBeGreaterThan(0)
  })

  it('taxes realized gains and cuts shares, dividends and cost basis with the sales', () => {
    for (const { years } of trajectories.slice(0, 50)) {
      years.forEach(({ investments }, index) => {
        const { stockMarket } = investments.classes
        if (!(stockMarket.opening > 0.01)) return
        const kept = 1 - stockMarket.withdrawal / stockMarket.opening
        expect(stockMarket.capitalGainsTax).toBeCloseTo(
          Math.max(0, stockMarket.withdrawal - stockMarket.costBasisSold) * 0.25,
          4,
        )
        expect(stockMarket.closingShares).toBeCloseTo(stockMarket.shares * kept, 8)
        if (stockMarket.closing > 0.01) {
          expect(stockMarket.costBasisClosing).toBeCloseTo(stockMarket.costBasisOpening * kept, 4)
        }
        const next = years[index + 1]?.investments.classes.stockMarket
        if (next?.opening > 0.01) {
          expect(next.dividends).toBeCloseTo(stockMarket.dividends * kept * 1.03, 4)
        }
      })
    }
  })
})

describe('Retirement Monte Carlo: sampling', () => {
  it('is reproducible with a seed and different with another', () => {
    expect(run(rich())).toEqual(run(rich()))
    expect(run(rich(), { seed: 1 }).years).not.toEqual(run(rich(), { seed: 2 }).years)
  })

  it('keeps the markets of the shared years when the duration changes', () => {
    const short = run(rich({ years: 20 }))
    const long = run(rich({ years: 40 }))
    expect(long.years.slice(0, 21)).toEqual(short.years)
    expect(long.fundedProbabilityByYear.slice(0, 21)).toEqual(short.fundedProbabilityByYear)
  })

  it('samples the capital appreciation, not the total return, with the annual volatility', () => {
    // 7 % total return, 3 % of it dividends: the capital grows 4 % on average.
    const { nominal } = run(
      inputs({
        years: 1,
        classes: {
          stockMarket: { value: 100_000, capitalAppreciationPercent: 4, dividendAtStart: 2_400 },
        },
      }),
      { simulations: 60_000 },
    ).final.portfolio
    const { logMean, logStdDev } = lognormalParameters(4, 18, 1)
    expect(nominal.mean / 100_000).toBeCloseTo(1.04, 2)
    expect(nominal.p50 / 100_000).toBeCloseTo(Math.exp(logMean), 2)
    expect(Math.log(nominal.p90 / nominal.p10) / (2 * 1.28155)).toBeCloseTo(logStdDev, 2)
  })

  it.each([
    [4, 18],
    [1.5, 6],
    [8, 60],
  ])('reproduces an annual mean of %s %% and a volatility of %s %%', (mean, volatility) => {
    const sample = createGrowthSampler(
      [{ id: 'x', appreciationPercent: mean, volatilityPercent: volatility, fixedFactor: 1 }],
      1,
    )
    const random = createSeededRandom(11)
    const count = 400_000
    let sum = 0
    let squares = 0
    for (let index = 0; index < count; index += 1) {
      const growth = sample(random).x - 1
      sum += growth
      squares += growth ** 2
    }
    const average = sum / count
    const deviation = Math.sqrt(squares / count - average ** 2)
    expect(Math.abs(average * 100 - mean)).toBeLessThan(0.4)
    expect((deviation * 100) / volatility).toBeCloseTo(1, 1)
  })
})

describe('Retirement Monte Carlo: outputs', () => {
  it('orders the percentiles and computes those of the total on the total', () => {
    const { final } = run(rich())
    for (const figure of Object.values(final)) {
      const values = PERCENTILE_KEYS.map((key) => figure.nominal[key])
      expect(values).toEqual([...values].sort((left, right) => left - right))
      expect(values.every((value) => value >= 0)).toBe(true)
      expect(figure.real.p50).toBeCloseTo(figure.nominal.p50 / 1.02 ** 30, 1)
    }
    // The means add up; the percentiles, in general, do not.
    expect(final.wealth.nominal.mean).toBeCloseTo(
      final.portfolio.nominal.mean + final.cash.nominal.mean,
      1,
    )
  })

  it('does not mutate its inputs and rejects invalid settings', () => {
    const raw = rich()
    const copy = structuredClone(raw)
    run(raw)
    expect(raw).toEqual(copy)
    expect(() => run(rich(), { simulations: 0 })).toThrow(RangeError)
    expect(() => run(rich(), { seed: NaN })).toThrow(RangeError)
    expect(() => run(rich(), { volatilities: { stockMarket: -1 } })).toThrow(RangeError)
    expect(() => run(rich({ years: 0 }))).toThrow(RangeError)
  })
})

describe('Monte Carlo worker', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('runs the retirement simulation for its kind and reports an error', async () => {
    const postMessage = vi.fn()
    const worker = { postMessage }
    vi.stubGlobal('self', worker)
    await import('../../../src/workers/monte-carlo.worker.js')
    const options = { inputs: rich(), volatilities, simulations: 50, seed: 3 }
    worker.onmessage({ data: { kind: 'retirement', ...options } })
    expect(postMessage).toHaveBeenLastCalledWith({
      ok: true,
      result: simulateRetirementMonteCarlo(options),
    })
    worker.onmessage({ data: { kind: 'retirement', inputs: {} } })
    expect(postMessage).toHaveBeenLastCalledWith({ ok: false, message: expect.any(String) })
  })
})
