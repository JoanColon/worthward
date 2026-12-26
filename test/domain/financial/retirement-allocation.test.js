import { describe, expect, it } from 'vitest'
import {
  normalizeRetirementAllocation,
  portfolioShares,
  redistributeRetirementPortfolio,
  roundedShares,
} from '../../../functions/shared/plan/retirement-allocation.js'
import { RETIREMENT_INVESTMENT_CLASSES } from '../../../functions/shared/plan/retirement-engine.js'

const stock = { stockMarket: { value: 1_000_000, costBasis: 600_000 } }
const half = { stockMarket: 50, fixedIncome: 50 }
const run = (classes, allocation, capitalGainsTaxPercent = 25) =>
  redistributeRetirementPortfolio({ classes, allocation, capitalGainsTaxPercent })
const values = (result) =>
  Object.fromEntries(Object.entries(result.classes).map(([type, { value }]) => [type, value]))

describe('Initial redistribution of the retirement portfolio', () => {
  it('sells, taxes and buys as the reference example', () => {
    const result = run(stock, half)
    const { stockMarket, fixedIncome, crypto } = result.classes
    expect(stockMarket.sold).toBeCloseTo(526_315.79, 2)
    expect(stockMarket.realizedGain).toBeCloseTo(210_526.32, 2)
    expect(result.capitalGainsTax).toBeCloseTo(52_631.58, 2)
    expect(fixedIncome.purchase).toBeCloseTo(473_684.21, 2)
    expect(stockMarket.value).toBeCloseTo(473_684.21, 2)
    expect(fixedIncome.value).toBeCloseTo(473_684.21, 2)
    expect(result.startingPortfolio).toBeCloseTo(947_368.42, 2)
    // The basis falls with the shares sold; the new class enters at what it costs.
    expect(stockMarket.costBasis).toBeCloseTo(600_000 * (1 - 0.52631579), 1)
    expect(fixedIncome.costBasis).toBeCloseTo(fixedIncome.value, 6)
    expect(crypto).toMatchObject({ value: 0, costBasis: 0, sold: 0, purchase: 0 })
  })

  it('does nothing without an allocation, at the target or without a portfolio', () => {
    const classes = {
      stockMarket: { value: 612_345.67, costBasis: 300_000 },
      crypto: { value: 87_654.33, costBasis: 10_000 },
    }
    const shares = portfolioShares({ stockMarket: 612_345.67, crypto: 87_654.33 })
    for (const allocation of [null, shares]) {
      const result = run(classes, allocation)
      expect(result).toMatchObject({ changed: false, sales: 0, purchases: 0, capitalGainsTax: 0 })
      expect(result.startingPortfolio).toBe(result.originalPortfolio)
      expect(result.classes).toMatchObject(classes)
    }
    expect(run({}, half)).toMatchObject({ changed: false, startingPortfolio: 0 })
  })

  it('keeps the whole portfolio without gains, or without tax', () => {
    const flat = run({ stockMarket: { value: 1_000, costBasis: 1_000 } }, half)
    expect(flat).toMatchObject({ startingPortfolio: 1_000, capitalGainsTax: 0, sales: 500 })
    expect(run(stock, half, 0).startingPortfolio).toBe(1_000_000)
  })

  it('does not tax a loss nor offset it against the gain of another class', () => {
    const loss = { value: 400_000, costBasis: 500_000 }
    const alone = run({ stockMarket: loss }, half)
    expect(alone.startingPortfolio).toBe(400_000)
    expect(alone.classes.stockMarket.realizedGain).toBeCloseTo(-50_000)
    expect(alone.classes.stockMarket.costBasis).toBeCloseTo(250_000)

    const mixed = run(
      { stockMarket: loss, crypto: { value: 100_000, costBasis: 40_000 } },
      { fixedIncome: 100 },
    )
    expect(mixed.capitalGainsTax).toBeCloseTo(60_000 * 0.25)
    expect(mixed.classes.stockMarket).toMatchObject({ value: 0, costBasis: 0 })
  })

  it('sells a class that only exceeds its target once the tax is paid', () => {
    // Fixed income is exactly at its share before tax, and above it afterwards.
    const result = run(
      {
        stockMarket: { value: 500, costBasis: 0 },
        fixedIncome: { value: 500, costBasis: 500 },
      },
      { stockMarket: 0, fixedIncome: 50, crypto: 50 },
    )
    expect(result.startingPortfolio).toBeCloseTo(875)
    expect(result.classes.fixedIncome.sold).toBeCloseTo(62.5)
  })

  it('reaches the target and reconciles for any combination', () => {
    let seed = 7
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647
    for (let round = 0; round < 2_000; round += 1) {
      const classes = Object.fromEntries(
        RETIREMENT_INVESTMENT_CLASSES.map((type) => {
          const value = random() < 0.25 ? 0 : random() * 1_000_000
          return [type, { value, costBasis: value * random() * 1.4 }]
        }),
      )
      const weights = RETIREMENT_INVESTMENT_CLASSES.map(() => (random() < 0.25 ? 0 : random()))
      const total = weights.reduce((sum, weight) => sum + weight, 0)
      if (!total) continue
      const allocation = Object.fromEntries(
        RETIREMENT_INVESTMENT_CLASSES.map((type, index) => [type, (weights[index] / total) * 100]),
      )
      const before = structuredClone(classes)
      const result = run(classes, allocation, random() * 100)
      expect(classes).toEqual(before)
      const { originalPortfolio, startingPortfolio, capitalGainsTax } = result
      expect(startingPortfolio).toBeCloseTo(originalPortfolio - capitalGainsTax, 3)
      expect(result.purchases).toBeCloseTo(result.sales - capitalGainsTax, 3)
      for (const [type, row] of Object.entries(result.classes)) {
        expect(row.value).toBeCloseTo((allocation[type] / 100) * startingPortfolio, 3)
        expect(row.costBasis).toBeGreaterThanOrEqual(0)
        expect(Math.min(row.sold, row.purchase)).toBe(0)
      }
    }
  })

  it('survives a tax that takes everything it sells', () => {
    const result = run({ stockMarket: { value: 1_000, costBasis: 0 } }, { fixedIncome: 100 }, 100)
    expect(result.startingPortfolio).toBe(0)
    expect(Object.values(values(result)).every((value) => value === 0)).toBe(true)
  })

  it('rounds the shares to one decimal without losing the total', () => {
    const third = { stockMarket: 100 / 3, fixedIncome: 100 / 3, crypto: 100 / 3 }
    expect(roundedShares(third)).toEqual({
      stockMarket: 33.4,
      fixedIncome: 33.3,
      crypto: 33.3,
      other: 0,
    })
    expect(normalizeRetirementAllocation(roundedShares(third))).not.toBeNull()
    expect(roundedShares({})).toEqual({ stockMarket: 0, fixedIncome: 0, crypto: 0, other: 0 })
  })

  it('only accepts shares of the financial classes that add up to 100', () => {
    expect(normalizeRetirementAllocation(half)).toEqual({ ...half, crypto: 0, other: 0 })
    for (const invalid of [
      { stockMarket: 60, fixedIncome: 50 },
      { stockMarket: 40 },
      { stockMarket: 110, fixedIncome: -10 },
      { stockMarket: 50, cash: 50 },
      { stockMarket: 'x', fixedIncome: 100 },
      {},
      null,
    ]) {
      expect(normalizeRetirementAllocation(invalid)).toBeNull()
      if (invalid) expect(() => run(stock, invalid)).toThrow(RangeError)
    }
  })
})
