import { describe, expect, it } from 'vitest'
import {
  RETIREMENT_ASSET_CLASSES,
  RETIREMENT_FUNDING_TOLERANCE,
  constantGrowthFactors,
  normalizeRetirementInputs,
  projectRetirement,
  retirementInflationFactor,
  retirementYearStep,
} from '../../../functions/shared/plan/retirement-withdrawals.js'

const flat = (value) => Object.fromEntries(RETIREMENT_ASSET_CLASSES.map((type) => [type, value]))
const only = (type, value) => ({ [type]: value })

const base = {
  balances: only('stockMarket', 500_000),
  annualCostAtRetirement: 25_000,
  annualOtherIncomeAtRetirement: 5_000,
  withdrawalRatePercent: 4,
  inflationAnnualPercent: 2,
  years: 30,
}
const sevenPercent = constantGrowthFactors(flat(1.07))
const run = (overrides = {}, factors = sevenPercent) =>
  projectRetirement({ ...base, ...overrides }, { growthFactorsForYear: factors })

describe('retirement withdrawals: reference case', () => {
  it.each(['fixed', 'percentage'])('settles the first year (%s)', (strategy) => {
    const [first] = run({ strategy }).years
    expect(first.withdrawal).toBe(20_000)
    expect(first.otherIncome).toBe(5_000)
    expect(first.availableIncome).toBe(25_000)
    expect(first.cost).toBe(25_000)
    expect(first.openingPortfolio).toBe(500_000)
    expect(first.closingPortfolio).toBeCloseTo(513_600, 6)
  })

  it('indexes the fixed withdrawal, the cost and the other income once', () => {
    const [, second] = run({ strategy: 'fixed' }).years
    expect(second.withdrawal).toBeCloseTo(20_400, 6)
    expect(second.cost).toBeCloseTo(25_500, 6)
    expect(second.otherIncome).toBeCloseTo(5_100, 6)
  })

  it('takes the percentage from the opening portfolio, without indexing it again', () => {
    const [, second] = run({ strategy: 'percentage' }).years
    expect(second.openingPortfolio).toBeCloseTo(513_600, 6)
    expect(second.withdrawal).toBeCloseTo(20_544, 6)
  })

  it('never inflates twice: the fixed withdrawal of year n is P0 x W x (1 + i)^(n - 1)', () => {
    const { years } = run({ strategy: 'fixed' })
    for (const row of years) {
      expect(row.withdrawal).toBeCloseTo(500_000 * 0.04 * 1.02 ** (row.year - 1), 6)
      expect(row.inflationFactor).toBe(retirementInflationFactor(2, row.year))
    }
  })

  it('uses one step for every year: the projection is the step applied in sequence', () => {
    const inputs = normalizeRetirementInputs({ ...base, strategy: 'percentage', years: 5 })
    let balances = { ...inputs.balances }
    const rows = []
    for (let year = 1; year <= 5; year += 1) {
      const step = retirementYearStep({
        inputs,
        year,
        openingBalances: balances,
        growthFactors: flat(1.07),
      })
      rows.push(step)
      balances = step.closingBalances
    }
    expect(run({ strategy: 'percentage', years: 5 }).years).toEqual(rows)
  })
})

describe('retirement withdrawals: several asset classes', () => {
  const balances = { cash: 100_000, stockMarket: 400_000 }
  const factors = { ...flat(1), cash: 1.02, stockMarket: 1.08 }

  it('takes the withdrawal from every class in proportion to its balance, then grows each one', () => {
    const [first] = run(
      { balances, annualOtherIncomeAtRetirement: 0 },
      constantGrowthFactors(factors),
    ).years
    // 20,000 withdrawn: 4,000 from Cash (20%) and 16,000 from stocks (80%).
    expect(first.closingBalances.cash).toBeCloseTo(96_000 * 1.02, 9)
    expect(first.closingBalances.stockMarket).toBeCloseTo(384_000 * 1.08, 9)
    expect(first.closingPortfolio).toBeCloseTo(97_920 + 414_720, 9)
  })

  it('does not rebalance: the proportions drift with the returns', () => {
    const { years } = run(
      { balances, annualOtherIncomeAtRetirement: 0 },
      constantGrowthFactors(factors),
    )
    const share = (row) => row.closingBalances.cash / row.closingPortfolio
    expect(share(years[0])).toBeLessThan(0.2)
    expect(share(years[5])).toBeLessThan(share(years[0]))
  })

  it('equals the single-class case when every class grows the same', () => {
    const split = run({ balances: { cash: 100_000, stockMarket: 150_000, crypto: 250_000 } }).years
    const single = run().years
    split.forEach((row, index) => {
      expect(row.withdrawal).toBeCloseTo(single[index].withdrawal, 6)
      expect(row.closingPortfolio).toBeCloseTo(single[index].closingPortfolio, 6)
    })
  })
})

describe('retirement withdrawals: coverage and depletion', () => {
  it('keeps going after the portfolio is exhausted', () => {
    const { years, summary } = run({
      balances: only('cash', 30_000),
      annualOtherIncomeAtRetirement: 0,
      withdrawalRatePercent: 50,
      years: 5,
    })
    // Fixed 15,000 a year indexed, with 30,000: the second year withdraws what is left.
    expect(years[0].withdrawal).toBe(15_000)
    expect(years.at(-1).withdrawal).toBe(0)
    expect(years.at(-1).cost).toBeGreaterThan(0)
    expect(summary.portfolioDepletedYear).not.toBeNull()
    expect(years.every((row) => row.closingPortfolio >= 0)).toBe(true)
  })

  it('pays the cost with external income alone when the portfolio is empty', () => {
    const { years, summary } = run({
      balances: {},
      annualOtherIncomeAtRetirement: 30_000,
      years: 10,
    })
    expect(years.every((row) => row.withdrawal === 0 && row.funded)).toBe(true)
    expect(summary.yearsFullyFunded).toBe(10)
    expect(summary.firstGapYear).toBeNull()
  })

  it('reports a shortfall even with a positive portfolio', () => {
    const { years, summary } = run({
      annualOtherIncomeAtRetirement: 0,
      annualCostAtRetirement: 60_000,
    })
    expect(years[0].shortfall).toBeCloseTo(40_000, 6)
    expect(years[0].closingPortfolio).toBeGreaterThan(0)
    expect(years[0].funded).toBe(false)
    expect(summary.firstGapYear).toBe(1)
    expect(summary.yearsFullyFunded).toBe(0)
  })

  it('treats income exactly equal to the cost as funded', () => {
    const [first] = run({ annualOtherIncomeAtRetirement: 5_000 }).years
    expect(first.availableIncome).toBe(first.cost)
    expect(first.funded).toBe(true)
    expect(first.shortfall).toBe(0)
    expect(first.surplus).toBe(0)
  })

  it('tolerates only an explicit, tiny difference', () => {
    const base0 = run({ annualCostAtRetirement: 25_000 + RETIREMENT_FUNDING_TOLERANCE / 2 })
      .years[0]
    expect(base0.funded).toBe(true)
    const gap = run({ annualCostAtRetirement: 25_000.01 }).years[0]
    expect(gap.funded).toBe(false)
  })

  it('finds the first gap and the years that change coverage', () => {
    // Pension covers the cost early; withdrawals alone cannot keep up with a fast-growing cost.
    const { summary, years } = run(
      {
        annualCostAtRetirement: 24_000,
        annualOtherIncomeAtRetirement: 4_000,
        inflationAnnualPercent: 6,
        withdrawalRatePercent: 4,
        strategy: 'percentage',
      },
      constantGrowthFactors(flat(1.02)),
    )
    expect(summary.firstGapYear).toBe(years.find(({ funded }) => !funded).year)
    expect(summary.coverageChanges).toContain(summary.firstGapYear)
    expect(summary.finalShortfall).toBeGreaterThan(0)
  })

  it('does not count a year funded because a later one recovers', () => {
    const factors = (year) => flat(year === 3 ? 0.5 : 1.3)
    const { summary, years } = run({ strategy: 'percentage', years: 8 }, factors)
    expect(years.some((row) => !row.funded)).toBe(true)
    expect(summary.yearsFullyFunded).toBe(years.filter((row) => row.funded).length)
    expect(summary.yearsFullyFunded).toBeLessThan(8)
  })

  it('reads coverage as available income over cost, not applicable without a cost', () => {
    const noCost = run({ annualCostAtRetirement: 0 })
    expect(noCost.summary.initialCoverage).toBeNull()
    expect(noCost.summary.costIsZero).toBe(true)
    expect(noCost.years.every((row) => row.funded)).toBe(true)
    expect(Number.isFinite(noCost.summary.closingPortfolio)).toBe(true)
    expect(run().summary.initialCoverage).toBe(1)
  })

  it('handles an empty portfolio with the percentage strategy without NaN', () => {
    const { years } = run({
      balances: {},
      strategy: 'percentage',
      annualOtherIncomeAtRetirement: 0,
    })
    for (const row of years) {
      expect(
        Object.values(row)
          .filter((value) => typeof value === 'number')
          .every(Number.isFinite),
      ).toBe(true)
    }
  })

  it('runs a fifty-year retirement', () => {
    const { years, summary } = run({ years: 50 })
    expect(years).toHaveLength(50)
    expect(summary.totalYears).toBe(50)
  })

  it('summarizes the first and last years of the projection', () => {
    const { summary, years } = run({ years: 10 })
    expect(summary.initialAvailableIncome).toBe(years[0].availableIncome)
    expect(summary.closingPortfolio).toBe(years.at(-1).closingPortfolio)
  })
})

describe('retirement withdrawals: factors and validation', () => {
  it('asks the provider for the factors of every year, in order', () => {
    const asked = []
    run({ years: 4 }, (year) => {
      asked.push(year)
      return flat(1)
    })
    expect(asked).toEqual([1, 2, 3, 4])
  })

  it('needs a growth provider', () => {
    expect(() => projectRetirement(base)).toThrow(TypeError)
  })

  it.each([
    ['a negative balance', { balances: only('cash', -1) }],
    ['a non-finite balance', { balances: only('cash', Infinity) }],
    ['NaN cost', { annualCostAtRetirement: NaN }],
    ['a negative cost', { annualCostAtRetirement: -1 }],
    ['a negative other income', { annualOtherIncomeAtRetirement: -1 }],
    ['a negative rate', { withdrawalRatePercent: -1 }],
    ['a rate above 100%', { withdrawalRatePercent: 101 }],
    ['an unknown strategy', { strategy: 'guaranteed' }],
    ['inflation of -100%', { inflationAnnualPercent: -100 }],
    ['non-integer years', { years: 10.5 }],
    ['zero years', { years: 0 }],
    ['too many years', { years: 101 }],
  ])('rejects %s', (_name, overrides) => {
    expect(() => run(overrides)).toThrow(RangeError)
  })

  it('treats a missing balance as zero and keeps every class', () => {
    const inputs = normalizeRetirementInputs({ ...base, balances: only('cash', 10) })
    expect(inputs.balances).toEqual({ ...flat(0), cash: 10 })
    expect(inputs.startingPortfolio).toBe(10)
  })
})
