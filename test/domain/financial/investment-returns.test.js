import { describe, expect, it } from 'vitest'
import { resolveInvestmentReturns } from '../../../functions/shared/plan/investment-returns.js'
import {
  deterministicInvestmentGrowthFactor,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { simulateMonteCarlo } from '../../../functions/shared/plan/monte-carlo.js'
import {
  netIncomeReturnPercent,
  normalizeStrategyScenario,
} from '../../../functions/shared/plan/what-if.js'
import { buildInvestmentIncomeReference } from '../../../src/domain/financial/investment-income.js'
import { buildStrategySimulation } from '../../../src/domain/financial/strategy-projection.js'
import {
  buildRetirementPlan,
  DEFAULT_RETIREMENT_STATE,
} from '../../../src/domain/financial/retirement-plan.js'
import { buildRetirementReference } from '../../../src/domain/financial/retirement-reference.js'

const resolve = (scenario, stock) =>
  resolveInvestmentReturns({
    scenario: { returnSources: { stockMarket: 'model' }, ...scenario },
    classIncome: { stockMarket: stock },
  }).stockMarket

describe('return contract of an investment type', () => {
  const scenario = { investmentReturns: { stockMarket: 8 } }

  it.each([
    [0, 8, 3, 8],
    [0.5, 8, 3, 6.5],
    [1, 8, 3, 5],
  ])(
    'available share %s: total %s, yield %s => effective %s',
    (share, total, yieldPercent, effective) => {
      const row = resolve(scenario, { yieldPercent, availableShare: share })
      expect(row.totalReturnPercent).toBe(total)
      expect(row.appreciationPercent).toBeCloseTo(5)
      expect(row.effectivePercent).toBeCloseTo(effective)
      // Appreciation plus the part of the yield that stays in the position.
      expect(row.appreciationPercent + row.reinvestedYieldPercent).toBeCloseTo(effective)
    },
  )

  it('has no split in the default total return: all of it is capital appreciation', () => {
    const rows = resolveInvestmentReturns({
      scenario: {},
      classIncome: { stockMarket: { yieldPercent: 2.4, availableShare: 1 } },
    })
    expect(rows.stockMarket).toMatchObject({
      totalReturnPercent: 7,
      yieldPercent: 0,
      yieldSource: 'none',
      appreciationPercent: 7,
      effectivePercent: 7,
      modelYieldPercent: 2.4,
    })
    expect(rows.fixedIncome).toMatchObject({ yieldPercent: 0, appreciationPercent: 2.5 })
    // Not even a model income changes the total of the types that cannot follow it.
    for (const type of ['crypto', 'businessEquity', 'other']) {
      const row = resolveInvestmentReturns({
        scenario: {},
        classIncome: { [type]: { yieldPercent: 4, availableShare: 1 } },
      })[type]
      expect(row.yieldPercent).toBe(0)
      expect(row.effectivePercent).toBe(row.totalReturnPercent)
    }
  })

  it('takes the yield from the model when the scenario chooses its financial model return', () => {
    const row = resolveInvestmentReturns({
      scenario: {
        investmentReturns: { stockMarket: 7 },
        returnSources: { stockMarket: 'model' },
      },
      classIncome: { stockMarket: { yieldPercent: 2.4, availableShare: 0.5 } },
    }).stockMarket
    // The total stays 7 and the appreciation is what the model's yield leaves.
    expect(row).toMatchObject({ yieldSource: 'model', yieldPercent: 2.4, totalReturnPercent: 7 })
    expect(row.appreciationPercent).toBeCloseTo(4.6)
    expect(row.effectivePercent).toBeCloseTo(7 - 2.4 * 0.5)
    const empty = resolveInvestmentReturns({
      scenario: { returnSources: { stockMarket: 'model' } },
      classIncome: { stockMarket: { yieldPercent: null, availableShare: null } },
    }).stockMarket
    expect(empty).toMatchObject({ yieldPercent: 0, appreciationPercent: 7, effectivePercent: 7 })
  })

  it('changes nothing without income in the model', () => {
    const none = resolve(scenario, { yieldPercent: null, availableShare: null })
    expect(none).toMatchObject({ yieldSource: 'model', yieldPercent: 0, effectivePercent: 8 })
    expect(none.appreciationPercent).toBe(8)
  })

  it('admits a negative appreciation and a negative effective return', () => {
    const row = resolve(
      { investmentReturns: { stockMarket: 2 } },
      { yieldPercent: 3, availableShare: 1 },
    )
    expect(row.appreciationPercent).toBeCloseTo(-1)
    expect(row.effectivePercent).toBeCloseTo(-1)
    // The projection loses value instead of turning the loss into zero.
    expect(deterministicInvestmentGrowthFactor('stockMarket', { stockMarket: -1 })).toBeLessThan(1)
  })

  it('keeps a negative total return: a high-yield bond can lose value overall', () => {
    const scenario = normalizeStrategyScenario({
      id: 'a',
      investmentReturns: { fixedIncome: -1.5, stockMarket: -120 },
    })
    expect(scenario.investmentReturns.fixedIncome).toBe(-1.5)
    // Out of range falls back to the default instead of being clamped.
    expect(scenario.investmentReturns.stockMarket).toBe(7)
    const row = resolveInvestmentReturns({ scenario, classIncome: {} }).fixedIncome
    expect(row.totalReturnPercent).toBe(-1.5)
    expect(row.appreciationPercent).toBeCloseTo(-1.5)
  })

  it('no longer stores a manual yield', () => {
    const next = normalizeStrategyScenario({ id: 'a', investmentYields: { stockMarket: 3.5 } })
    expect(next.investmentYields).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------
// Financial Model
// ---------------------------------------------------------------------------------------------

const income = (monthly, extra = {}) => ({
  itemName: 'Income',
  total: monthly,
  memberValues: { m1: monthly },
  disposablePercentage: 100,
  ...extra,
})
const asset = (total) => ({ itemName: 'Asset', total, memberValues: { m1: total } })

function modelYear({
  dividends = {},
  rentals = {},
  interest = {},
  salary = { s1: income(4_000) },
  assets = {},
  realEstate = {},
}) {
  const month = {
    income: {
      categories: {
        salary: { subcategories: { salary: { items: salary } } },
        investments: {
          subcategories: { dividends: { items: dividends }, interest: { items: interest } },
        },
        rental: { subcategories: { rental: { items: rentals } } },
      },
    },
    assets: {
      categories: {
        cash: { subcategories: { savings_account: { items: { c: asset(20_000) } } } },
        investment: { subcategories: assets },
        real_estate: { subcategories: realEstate },
      },
    },
    expenses: {
      categories: {
        living: {
          subcategories: {
            food: {
              items: {
                f: {
                  itemName: 'Food',
                  total: 2_000,
                  effective: 2_000,
                  memberValues: { m1: 2_000 },
                },
              },
            },
          },
        },
      },
    },
  }
  return {
    months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [String(index + 1).padStart(2, '0'), month]),
    ),
  }
}
const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

describe('income of each investment type', () => {
  // 400 000 in two brokers, 100 000 in bonds, two rentals: one with a valuation model.
  const year = deepFreeze(
    modelYear({
      assets: {
        brokerage: { items: { b1: asset(300_000), b2: asset(100_000) } },
        bonds: { items: { f1: asset(100_000) } },
      },
      realEstate: {
        rental_property: { items: { flat: asset(200_000), studio: asset(100_000) } },
      },
      dividends: {
        d1: income(1_000, { portfolioAssetId: 'b1', disposablePercentage: 100 }),
        d2: income(250, { portfolioAssetId: 'b2', disposablePercentage: 40 }),
        d3: income(100, { portfolioAssetId: 'f1', disposablePercentage: 0 }),
        d4: income(50, { itemName: 'Loose' }),
      },
      interest: { i1: income(30) },
      rentals: {
        r1: income(500, { propertyAssetId: 'flat' }),
        r2: income(300, { propertyAssetId: 'studio' }),
        r3: income(100),
      },
    }),
  )
  const balances = {
    stockMarket: 400_000,
    fixedIncome: 100_000,
    realEstate: 300_000,
    crypto: 0,
    businessEquity: 0,
    other: 0,
  }
  const read = (extra = {}) =>
    buildInvestmentIncomeReference({
      financialYear: year,
      month: '12',
      startingBalances: balances,
      ...extra,
    })

  it('weights yield and available share by amount over several portfolios', () => {
    const { stockMarket } = read().classes
    // 12 000 + 3 000 over 400 000; available: 12 000 + 40 % of 3 000.
    expect(stockMarket.yieldPercent).toBeCloseTo(3.75)
    expect(stockMarket.availableShare).toBeCloseTo((12_000 + 1_200) / 15_000)
  })

  it('treats a fully reinvested class and an empty one', () => {
    const { fixedIncome, crypto } = read().classes
    expect(fixedIncome.yieldPercent).toBeCloseTo(1.2)
    expect(fixedIncome.availableShare).toBe(0)
    expect(crypto.yieldPercent).toBeNull()
  })

  it('ties rents to their property and skips the properties that follow a valuation model', () => {
    const plain = read().classes.realEstate
    expect(plain.incomeAnnual).toBeCloseTo((500 + 300) * 12)
    expect(plain.yieldPercent).toBeCloseTo(((500 + 300) * 12 * 100) / 300_000)
    const modeled = read({ modeledProperties: [{ id: 'flat', currentValue: 200_000 }] }).classes
      .realEstate
    // Only the studio is grown by the scenario return: 3 600 over its 100 000.
    expect(modeled.incomeAnnual).toBeCloseTo(300 * 12)
    expect(modeled.yieldPercent).toBeCloseTo(3.6)
  })

  it('reports as unattributed the income it cannot assign, and never adjusts a return for it', () => {
    // Loose dividend 600, interest 360, unlinked rent 1 200.
    expect(read().unattributedAvailable).toBeCloseTo(600 + 360 + 1_200)
  })

  it('does not change the model', () => {
    expect(() => read()).not.toThrow()
    expect(Object.isFrozen(year.months['12'])).toBe(true)
  })

  it('respects the member scope', () => {
    const m2 = buildInvestmentIncomeReference({
      financialYear: year,
      month: '12',
      memberId: 'm2',
      startingBalances: { stockMarket: 1 },
    })
    expect(m2.classes.stockMarket.incomeAnnual).toBe(0)
  })
})

// ---------------------------------------------------------------------------------------------
// Strategy, Monte Carlo and Retirement share one contract
// ---------------------------------------------------------------------------------------------

describe('the contract in the strategy simulation', () => {
  const build = (disposable, scenario = {}) =>
    buildStrategySimulation({
      financialYear: modelYear({
        assets: { brokerage: { items: { b1: asset(400_000) }, total: 400_000 } },
        dividends: {
          d1: income(1_000, { portfolioAssetId: 'b1', disposablePercentage: disposable }),
        },
      }),
      month: '12',
      scenario: {
        allocation: { cash: 0, invest: 100, debt: 0 },
        investmentMix: { stockMarket: { allocation: 100 } },
        investmentReturns: { stockMarket: 8 },
        returnSources: { stockMarket: 'model' },
        horizonYears: 10,
        ...scenario,
      },
      asOfDate: '2026-12-15',
    })

  it.each([
    [100, 5],
    [50, 6.5],
    [0, 8],
  ])('%s %% available gives an effective return of %s %%', (disposable, effective) => {
    const simulation = build(disposable)
    expect(simulation.input.scenario.investmentReturns.stockMarket).toBeCloseTo(effective)
    expect(simulation.returns.stockMarket.totalReturnPercent).toBe(8)
    expect(simulation.returns.stockMarket.appreciationPercent).toBeCloseTo(5)
  })

  it('counts the income once: what is available adds to savings and no longer grows the position', () => {
    const run = (disposable) => simulateAllocationStrategy(build(disposable).input)
    const reinvested = run(0)
    const available = run(100)
    // The same savings capacity in both would double count; here the available income is in the
    // capacity and out of the return.
    const savingsOf = (disposable) => build(disposable).monthlySavings
    expect(savingsOf(100)).toBeGreaterThan(savingsOf(0))
    expect(available.strategy.investmentBalances?.stockMarket ?? 0).toBeDefined()
    // Cost basis: reinvested income raises what was contributed, available income does not.
    const contributed = (result) =>
      result.strategy.monthlyPoints.at(-1).investmentContributedBalances.stockMarket
    const newMoney = (disposable) => build(disposable).monthlySavings * 120
    expect(contributed(available)).toBeCloseTo(newMoney(100), 0)
    expect(contributed(reinvested)).toBeGreaterThan(newMoney(0))
  })

  it('matches the Monte Carlo at zero volatility, also with a negative effective return', () => {
    const simulation = build(100, {
      investmentReturns: { stockMarket: 2 },
      investmentVolatilities: { stockMarket: 0 },
    })
    expect(simulation.input.scenario.investmentReturns.stockMarket).toBeCloseTo(-1)
    const deterministic = simulateAllocationStrategy(simulation.input)
    const monteCarlo = simulateMonteCarlo({ ...simulation.input, simulations: 5, seed: 7 })
    const finalInvestments = deterministic.strategy.investmentValue
    expect(monteCarlo.years.at(-1).nominal.p50).toBeCloseTo(finalInvestments, 0)
  })

  it('lets the retirement start from the same total, appreciation and yield', () => {
    const simulation = build(100)
    const scenario = {
      ...simulation.input.scenario,
      investmentReturns: { stockMarket: simulation.returns.stockMarket.totalReturnPercent },
      investmentYields: {},
    }
    const reference = buildRetirementReference({
      financialYear: modelYear({
        assets: { brokerage: { items: { b1: asset(400_000) }, total: 400_000 } },
        dividends: { d1: income(1_000, { portfolioAssetId: 'b1' }) },
      }),
      month: '12',
      startingBalances: { stockMarket: 400_000 },
    })
    const plan = buildRetirementPlan({
      state: { ...DEFAULT_RETIREMENT_STATE, retirementYear: 2030 },
      asOfDate: '2026-12-15',
      horizonYears: 10,
      projectionUntil: () => ({
        monthlyPoints: simulateAllocationStrategy(simulation.input).strategy.monthlyPoints,
        debtPlan: null,
      }),
      scenario,
      reference,
    })
    const stock = plan.classes.find(({ type }) => type === 'stockMarket')
    expect(stock.totalReturnPercent).toBe(8)
    expect(stock.dividendYieldPercent).toBeCloseTo(3)
    expect(stock.capitalAppreciationPercent).toBeCloseTo(5)
  })
})

describe('tax on the income of an investment type', () => {
  const taxed = (scenario, stock) =>
    resolveInvestmentReturns({
      scenario: {
        investmentReturns: { stockMarket: 7 },
        returnSources: { stockMarket: 'model' },
        dividendTaxPercent: { stockMarket: 20 },
        ...scenario,
      },
      classIncome: { stockMarket: stock },
    })

  it('grosses up the net income of the model and splits the total on the gross yield', () => {
    const row = taxed({}, { yieldPercent: 2.4, availableShare: 0.5 }).stockMarket
    expect(row.modelYieldPercent).toBe(2.4)
    expect(row.yieldPercent).toBeCloseTo(3)
    expect(row.netYieldPercent).toBeCloseTo(2.4)
    expect(row.taxPercent).toBe(20)
    expect(row.appreciationPercent).toBeCloseTo(4)
    // What the type grows by once the tax has left it: appreciation plus the net yield.
    expect(row.returnAfterTaxPercent).toBeCloseTo(6.4)
    // Appreciation plus the net income that stays in the position; the tax leaves it.
    expect(row.reinvestedYieldPercent).toBeCloseTo(1.2)
    expect(row.effectivePercent).toBeCloseTo(5.2)
  })

  it('only applies while the type follows the financial model', () => {
    const row = taxed({ returnSources: {} }, { yieldPercent: 2.4, availableShare: 0.5 }).stockMarket
    expect(row.taxPercent).toBe(0)
    expect(row.yieldPercent).toBe(0)
    expect(row.returnAfterTaxPercent).toBe(7)
    expect(row.effectivePercent).toBe(7)
  })

  it('changes nothing without a tax', () => {
    const none = taxed({ dividendTaxPercent: {} }, { yieldPercent: 2.4, availableShare: 0.5 })
    expect(none.stockMarket.taxPercent).toBe(0)
    expect(none.stockMarket.returnAfterTaxPercent).toBeCloseTo(7)
    expect(none.stockMarket.effectivePercent).toBeCloseTo(7 - 2.4 * 0.5)
  })

  it('ignores the tax of types that cannot follow the model', () => {
    const rows = taxed({ dividendTaxPercent: { crypto: 50, realEstate: 30 } }, null)
    expect(rows.crypto.taxPercent).toBe(0)
    expect(rows.realEstate.taxPercent).toBe(0)
  })

  it('stores only a rate above zero, within 0-99, for stock market and fixed income', () => {
    const stored = (dividendTaxPercent) =>
      normalizeStrategyScenario({ id: 'x', dividendTaxPercent }).dividendTaxPercent
    expect(stored({ stockMarket: 20, fixedIncome: 0, crypto: 30, realEstate: 10 })).toEqual({
      stockMarket: 20,
    })
    expect(stored({ stockMarket: 150 })).toEqual({ stockMarket: 99 })
    expect(stored({ stockMarket: 'x', fixedIncome: -5 })).toBeUndefined()
  })
})

describe('tax on the interest of Cash', () => {
  it('stores only a rate above zero, up to 99', () => {
    const stored = (cashTaxPercent) =>
      normalizeStrategyScenario({ id: 'x', cashTaxPercent }).cashTaxPercent
    expect(stored(19)).toBe(19)
    expect(stored(150)).toBe(99)
    expect(stored(0)).toBeUndefined()
    expect(stored('x')).toBeUndefined()
  })

  it('taxes a positive return only', () => {
    expect(netIncomeReturnPercent(2, 25)).toBeCloseTo(1.5)
    expect(netIncomeReturnPercent(2)).toBe(2)
    expect(netIncomeReturnPercent(-1, 25)).toBe(-1)
  })
})
