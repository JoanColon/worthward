import { describe, expect, it } from 'vitest'
import {
  RETIREMENT_INVESTMENT_CLASSES,
  normalizeRetirementInputs,
  projectRetirement,
  retirementYearSettlement,
  openingState,
} from '../../../functions/shared/plan/retirement-engine.js'

// A flat world by default: no growth, no inflation, one stock-market class.
const inputs = (overrides = {}) => ({
  startYear: 2040,
  years: 1,
  inflationAnnualPercent: 0,
  classes: {},
  cash: { value: 0, returnPercent: 0 },
  recurringCostAtStart: 0,
  debtPayments: [],
  incomeSources: [],
  ...overrides,
})
const stock = (value, extra = {}) => ({
  stockMarket: { value, capitalAppreciationPercent: 0, ...extra },
})
const source = (amount, extra = {}) => ({
  id: `s${Math.random()}`,
  type: 'pension',
  amount,
  baseYear: 2040,
  growthPercent: 0,
  ...extra,
})
const first = (overrides) => projectRetirement(inputs(overrides)).years[0]

describe('reference cases', () => {
  it('1. sells investments for what the income does not cover', () => {
    const row = first({
      classes: stock(400_000),
      recurringCostAtStart: 36_000,
      incomeSources: [source(24_000)],
      cash: { value: 5_000, returnPercent: 0 },
    })
    expect(row.investments.withdrawals).toBe(12_000)
    expect(row.funding.effectiveWithdrawalRate).toBeCloseTo(0.03)
    expect(row.funding.shortfall).toBe(0)
    expect(row.investments.closing).toBe(388_000)
    expect(row.cash.used).toBe(0)
    expect(row.cash.closing).toBe(5_000)
  })

  it('2. adds an income surplus to the cash reserve and sells nothing', () => {
    const row = first({
      classes: stock(400_000),
      recurringCostAtStart: 30_000,
      incomeSources: [source(40_000)],
      cash: { value: 1_000, returnPercent: 0 },
    })
    expect(row.investments.withdrawals).toBe(0)
    expect(row.cash.surplusAdded).toBe(10_000)
    expect(row.cash.closing).toBe(11_000)
  })

  it('3. uses cash once the investments are exhausted', () => {
    const row = first({
      classes: stock(5_000),
      cash: { value: 20_000, returnPercent: 0 },
      recurringCostAtStart: 25_000,
      incomeSources: [source(10_000)],
    })
    expect(row.investments.withdrawals).toBe(5_000)
    expect(row.cash.used).toBe(10_000)
    expect(row.cash.closing).toBe(10_000)
    expect(row.funding.shortfall).toBe(0)
    expect(row.funding.funded).toBe(true)
  })

  it('4. records a real shortfall', () => {
    const row = first({
      classes: stock(5_000),
      cash: { value: 3_000, returnPercent: 0 },
      recurringCostAtStart: 25_000,
      incomeSources: [source(10_000)],
    })
    expect(row.investments.withdrawals).toBe(5_000)
    expect(row.cash.used).toBe(3_000)
    expect(row.funding.shortfall).toBe(7_000)
    expect(row.funding.funded).toBe(false)
    expect(row.cash.closing).toBe(0)
  })

  it('5. pays dividends as income and applies only the capital appreciation', () => {
    // 3 % net dividend yield + 5 % capital appreciation = 8 % total return.
    const row = first({
      classes: stock(400_000, { capitalAppreciationPercent: 5, dividendAtStart: 12_000 }),
      recurringCostAtStart: 12_000,
    })
    expect(row.income.netDividends).toBe(12_000)
    expect(row.investments.withdrawals).toBe(0)
    expect(row.investments.capitalAppreciation).toBeCloseTo(20_000)
    expect(row.investments.closing).toBeCloseTo(420_000)
    expect(row.cash.surplusAdded).toBe(0)
  })

  it('6. a sale reduces the dividends of the following year in proportion', () => {
    const { years } = projectRetirement(
      inputs({
        years: 2,
        classes: stock(100_000, { dividendAtStart: 12_000 }),
        // Expenses leave a 10 000 need: 10 % of the 100 000 portfolio is sold in year 1.
        recurringCostAtStart: 22_000,
      }),
    )
    expect(years[0].income.netDividends).toBe(12_000)
    expect(years[0].investments.withdrawals).toBe(10_000)
    expect(years[1].income.netDividends).toBeCloseTo(10_800)
  })
})

describe('income sources', () => {
  it('starts a pension years after retirement and ends a rental on its end year', () => {
    const { years } = projectRetirement(
      inputs({
        years: 10,
        incomeSources: [
          source(20_000, { startYear: 2047 }),
          source(6_000, { type: 'rental', endYear: 2042 }),
        ],
      }),
    )
    expect(years.map((row) => row.income.pension)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 20_000, 20_000, 20_000,
    ])
    expect(years.map((row) => row.income.rental)).toEqual([
      6_000, 6_000, 6_000, 0, 0, 0, 0, 0, 0, 0,
    ])
  })

  it('expresses amounts in the money of their base year and grows them once', () => {
    // 10 000 in 2026 money, 3 % indexation: 2040 is 14 years later.
    const row = first({ incomeSources: [source(10_000, { baseYear: 2026, growthPercent: 3 })] })
    expect(row.income.pension).toBeCloseTo(10_000 * 1.03 ** 14)
  })

  it('keeps several sources of the same type apart and adds them', () => {
    const row = first({
      incomeSources: [
        source(1_000, { id: 'a', type: 'rental' }),
        source(2_500, { id: 'b', type: 'rental' }),
        source(900, { id: 'c', type: 'dividends' }),
      ],
    })
    expect(row.income.rental).toBe(3_500)
    expect(row.income.netDividends).toBe(900)
    expect(row.income.sources.map(({ id }) => id)).toEqual(['a', 'b', 'c'])
  })
})

describe('expenses', () => {
  it('applies the retirement inflation once, from the second year', () => {
    const { years } = projectRetirement(
      inputs({ years: 3, inflationAnnualPercent: 2, recurringCostAtStart: 10_000 }),
    )
    expect(years.map((row) => row.expenses.costOfLife)).toEqual([
      10_000,
      10_000 * 1.02,
      10_000 * 1.02 ** 2,
    ])
  })

  it('never indexes debt payments and lets them end during retirement', () => {
    const { years } = projectRetirement(
      inputs({
        years: 4,
        inflationAnnualPercent: 5,
        recurringCostAtStart: 10_000,
        debtPayments: [6_000, 6_000, 0, 0],
      }),
    )
    expect(years.map((row) => row.expenses.debtPayments)).toEqual([6_000, 6_000, 0, 0])
    expect(years[0].expenses.total).toBe(16_000)
    expect(years[3].expenses.total).toBeCloseTo(10_000 * 1.05 ** 3)
  })
})

describe('dividends', () => {
  it('grows the dividend per share with the price of the class, keeping the yield over the value', () => {
    const { years } = projectRetirement(
      inputs({
        years: 3,
        classes: stock(100_000, { capitalAppreciationPercent: 5, dividendAtStart: 3_000 }),
      }),
    )
    expect(years.map((row) => row.income.netDividends)).toEqual([3_000, 3_150, 3_307.5])
    // With no sales the yield over the opening value is the hypothesis every year.
    for (const row of years) {
      expect(row.income.netDividends / row.investments.opening).toBeCloseTo(0.03, 10)
    }
  })

  it('lets the dividends fall with the price when the class loses value', () => {
    const { years } = projectRetirement(
      inputs({
        years: 3,
        classes: stock(100_000, { capitalAppreciationPercent: -50, dividendAtStart: 3_000 }),
      }),
    )
    expect(years.map((row) => row.income.netDividends)).toEqual([3_000, 1_500, 750])
    expect(years[2].investments.opening).toBe(25_000)
  })

  it('follows the sampled growth of each class, not only the deterministic one', () => {
    const { years } = projectRetirement(
      inputs({
        years: 3,
        classes: stock(100_000, { capitalAppreciationPercent: 5, dividendAtStart: 3_000 }),
        dividendMode: 'market-linked',
      }),
      { growthForYear: (year) => ({ classes: { stockMarket: year === 1 ? 1.1 : 1 } }) },
    )
    years.forEach((row, index) =>
      expect(row.income.netDividends).toBeCloseTo([3_000, 3_300, 3_300][index], 6),
    )
  })

  it('grows the dividend per share by its own rate, apart from the appreciation', () => {
    const own = projectRetirement(
      inputs({
        years: 3,
        classes: stock(100_000, {
          capitalAppreciationPercent: 5,
          dividendGrowthPercent: 2,
          dividendAtStart: 3_000,
        }),
      }),
    )
    own.years.forEach((row, index) =>
      expect(row.income.netDividends).toBeCloseTo(3_000 * 1.02 ** index, 6),
    )
    // The capital still grows by the appreciation alone: the dividends are paid, not reinvested.
    expect(own.years[0].investments.classes.stockMarket.closing).toBeCloseTo(105_000, 6)
    // Without its own rate, the dividend follows the appreciation.
    const linked = projectRetirement(
      inputs({
        years: 3,
        classes: stock(100_000, { capitalAppreciationPercent: 5, dividendAtStart: 3_000 }),
      }),
    )
    linked.years.forEach((row, index) =>
      expect(row.income.netDividends).toBeCloseTo(3_000 * 1.05 ** index, 6),
    )
  })

  it('moves the yield over the value when growth and appreciation differ', () => {
    const { years } = projectRetirement(
      inputs({
        years: 11,
        classes: stock(100_000, {
          capitalAppreciationPercent: 5,
          dividendGrowthPercent: 0,
          dividendAtStart: 3_000,
        }),
      }),
    )
    const yieldOf = (row) => row.income.netDividends / row.investments.opening
    expect(yieldOf(years[0])).toBeCloseTo(0.03, 6)
    expect(yieldOf(years[10])).toBeCloseTo(0.03 / 1.05 ** 10, 6)
  })

  it('adds the dividends of what is invested in proportion', () => {
    // 13 000 of surplus buy 13 % more shares, which pay the dividend per share of the others.
    const { years } = projectRetirement(
      inputs({
        years: 2,
        classes: stock(100_000, { capitalAppreciationPercent: 0, dividendAtStart: 3_000 }),
        incomeSources: [source(10_000, { endYear: 2040 })],
        surplusDestination: 'portfolio',
      }),
    )
    expect(years[1].income.netDividends).toBeCloseTo(3_000 * 1.13, 6)
  })

  describe('with sampled markets', () => {
    const sampled = (extra, factor) =>
      projectRetirement(
        inputs({
          years: 2,
          classes: stock(100_000, {
            capitalAppreciationPercent: 5,
            dividendGrowthPercent: 5,
            dividendAtStart: 3_000,
          }),
          ...extra,
        }),
        { growthForYear: (year) => ({ classes: { stockMarket: year === 1 ? factor : 1 } }) },
      ).years[1].income.netDividends

    it('follows only part of a fall in the lower volatility mode', () => {
      // A 20 % fall moves the dividend by 25 % of it: -5 %.
      expect(sampled({}, 0.8)).toBeCloseTo(3_000 * 0.95, 6)
      expect(sampled({ dividendDownsideSensitivityPercent: 50 }, 0.8)).toBeCloseTo(2_700, 6)
    })

    it('keeps the growth rate when the market rises or stays flat', () => {
      expect(sampled({}, 1.3)).toBeCloseTo(3_150, 6)
      expect(sampled({}, 1)).toBeCloseTo(3_150, 6)
    })

    it('follows the whole move of the market in the market-linked mode', () => {
      expect(sampled({ dividendMode: 'market-linked' }, 0.8)).toBeCloseTo(2_400, 6)
      expect(sampled({ dividendMode: 'market-linked' }, 1.3)).toBeCloseTo(3_900, 6)
    })
  })

  it('cuts the dividends with the shares sold, not with the price', () => {
    const { years } = projectRetirement(
      inputs({
        years: 2,
        classes: stock(100_000, { capitalAppreciationPercent: 0, dividendAtStart: 3_000 }),
        recurringCostAtStart: 13_000,
      }),
    )
    // 10 000 sold in the first year: 10 % of the shares leave and the dividends fall by 10 %.
    expect(years[1].income.netDividends).toBeCloseTo(2_700, 6)
  })

  it('pays no dividends from a class with no capital', () => {
    const row = first({ classes: stock(0, { dividendAtStart: 5_000 }) })
    expect(row.income.netDividends).toBe(0)
  })

  it('tracks several classes with their own returns, dividends and sales', () => {
    const row = first({
      classes: {
        stockMarket: { value: 300_000, capitalAppreciationPercent: 5, dividendAtStart: 9_000 },
        fixedIncome: { value: 100_000, capitalAppreciationPercent: 0, dividendAtStart: 3_500 },
        crypto: { value: 0, capitalAppreciationPercent: 30 },
      },
      recurringCostAtStart: 52_500,
    })
    // 12 500 of dividends; the need of 40 000 is sold 3:1 between stocks and fixed income.
    expect(row.income.netDividends).toBe(12_500)
    expect(row.investments.classes.stockMarket.withdrawal).toBeCloseTo(30_000)
    expect(row.investments.classes.fixedIncome.withdrawal).toBeCloseTo(10_000)
    expect(row.investments.classes.stockMarket.closing).toBeCloseTo(270_000 * 1.05)
    expect(row.investments.classes.fixedIncome.closing).toBeCloseTo(90_000)
    expect(row.investments.classes.crypto.closing).toBe(0)
  })
})

describe('cash', () => {
  it('pays the year with the interest of the opening cash, which is not growth as well', () => {
    const row = first({
      cash: { value: 10_000, returnPercent: 10 },
      recurringCostAtStart: 4_000,
    })
    expect(row.income.cashInterest).toBeCloseTo(1_000)
    expect(row.income.total).toBeCloseTo(1_000)
    expect(row.cash.used).toBeCloseTo(3_000)
    expect(row.cash.closing).toBeCloseTo(7_000)
  })

  it('sells nothing when the dividends and the interest cover the expenses', () => {
    // 9 600 of dividends and 2% of 20 000 against 10 000.
    const row = first({
      classes: stock(320_000, { dividendAtStart: 9_600 }),
      cash: { value: 20_000, returnPercent: 2 },
      recurringCostAtStart: 10_000,
      targetWithdrawalRatePercent: 4,
    })
    expect(row.income.total).toBeCloseTo(10_000)
    expect(row.investments.netWithdrawals).toBeCloseTo(0)
    expect(row.cash.closing).toBeCloseTo(20_000)
  })

  it.each([
    ['cash', 10_200, 0],
    ['portfolio', 10_000, 200],
  ])('sends the interest left over to the %s like any surplus', (to, cash, invested) => {
    const row = first({
      classes: stock(100_000),
      cash: { value: 10_000, returnPercent: 2 },
      surplusDestination: to,
    })
    expect(row.cash.closing).toBeCloseTo(cash)
    expect(row.investments.surplusInvested).toBeCloseTo(invested)
  })

  it('keeps a negative return as a loss of the cash that is left, not as income', () => {
    const row = first({
      cash: { value: 10_000, returnPercent: -5 },
      recurringCostAtStart: 4_000,
    })
    expect(row.income.total).toBe(0)
    expect(row.cash.used).toBe(4_000)
    expect(row.cash.loss).toBeCloseTo(300)
    expect(row.cash.closing).toBeCloseTo(5_700)
  })

  it('gives the same years with the deterministic factors supplied from outside', () => {
    const base = inputs({
      years: 5,
      classes: stock(200_000, { capitalAppreciationPercent: 4, dividendAtStart: 5_000 }),
      cash: { value: 50_000, returnPercent: 2 },
      recurringCostAtStart: 20_000,
    })
    const growth = { classes: { stockMarket: 1.04 }, cash: 1.02 }
    expect(projectRetirement(base, { growthForYear: () => growth }).years).toEqual(
      projectRetirement(base).years,
    )
  })

  it('does not take the cash into the withdrawal rate nor the portfolio', () => {
    const row = first({
      classes: stock(100_000),
      cash: { value: 900_000, returnPercent: 0 },
      recurringCostAtStart: 5_000,
    })
    expect(row.funding.effectiveWithdrawalRate).toBeCloseTo(0.05)
    expect(row.investments.opening).toBe(100_000)
  })
})

describe('surplus destination', () => {
  const surplus = {
    classes: {
      stockMarket: { value: 300_000, capitalAppreciationPercent: 0, dividendAtStart: 9_000 },
      fixedIncome: { value: 100_000, capitalAppreciationPercent: 0, dividendAtStart: 0 },
    },
    incomeSources: [source(11_000)],
    recurringCostAtStart: 10_000,
    years: 2,
  }

  it('invests the surplus in proportion to the classes and raises their future dividends', () => {
    const { years } = projectRetirement(inputs({ ...surplus, surplusDestination: 'portfolio' }))
    // 10 000 of income surplus + the dividends of 9 000: 10 000 over 400 000 is bought.
    expect(years[0].income.total).toBe(20_000)
    expect(years[0].investments.surplusInvested).toBe(10_000)
    expect(years[0].cash.closing).toBe(0)
    expect(years[0].investments.closing).toBe(410_000)
    expect(years[1].income.netDividends).toBeCloseTo(9_000 * (1 + 7_500 / 300_000))
  })

  it('falls back to cash when nothing is invested', () => {
    const row = first({ incomeSources: [source(5_000)], surplusDestination: 'portfolio' })
    expect(row.cash.surplusAdded).toBe(5_000)
    expect(row.investments.surplusInvested).toBe(0)
  })
})

describe('invariants', () => {
  const rich = inputs({
    years: 40,
    inflationAnnualPercent: 2.5,
    classes: {
      stockMarket: { value: 500_000, capitalAppreciationPercent: 4, dividendAtStart: 15_000 },
      fixedIncome: { value: 120_000, capitalAppreciationPercent: 0.5, dividendAtStart: 3_000 },
      crypto: { value: 20_000, capitalAppreciationPercent: 8 },
    },
    cash: { value: 40_000, returnPercent: 2 },
    recurringCostAtStart: 55_000,
    debtPayments: Array.from({ length: 40 }, (_, index) => (index < 8 ? 9_000 : 0)),
    incomeSources: [
      source(18_000, { baseYear: 2030, growthPercent: 2, startYear: 2047 }),
      source(9_000, { type: 'rental', baseYear: 2030, growthPercent: 2, endYear: 2060 }),
    ],
  })

  it.each(['cash', 'portfolio'])('reconciles every year (surplus to %s)', (surplusDestination) => {
    const { years } = projectRetirement({ ...rich, surplusDestination })
    for (const row of years) {
      const { investments, cash, funding, expenses, income } = row
      expect(investments.closing).toBeCloseTo(
        investments.opening -
          investments.withdrawals +
          investments.capitalAppreciation +
          investments.surplusInvested,
        6,
      )
      expect(cash.closing).toBeCloseTo(cash.opening - cash.used + cash.surplusAdded - cash.loss, 6)
      expect(funding.incomeUsed + funding.capitalUsed + funding.shortfall).toBeCloseTo(
        expenses.total,
        6,
      )
      expect(funding.surplus).toBeCloseTo(cash.surplusAdded + investments.surplusInvested, 6)
      expect(income.total).toBeCloseTo(
        income.netDividends + income.cashInterest + income.rental + income.pension + income.other,
        6,
      )
    }
  })

  it('chains the closing balances into the next opening and never goes negative', () => {
    const tight = { ...rich, recurringCostAtStart: 200_000 }
    const { years } = projectRetirement(tight)
    years.forEach((row, index) => {
      expect(row.investments.closing).toBeGreaterThanOrEqual(0)
      expect(row.cash.closing).toBeGreaterThanOrEqual(0)
      for (const type of RETIREMENT_INVESTMENT_CLASSES) {
        expect(row.investments.classes[type].closing).toBeGreaterThanOrEqual(0)
      }
      if (index > 0) {
        expect(row.investments.opening).toBeCloseTo(years[index - 1].investments.closing, 6)
        expect(row.cash.opening).toBeCloseTo(years[index - 1].cash.closing, 6)
      }
    })
    expect(years.at(-1).funding.shortfall).toBeGreaterThan(0)
  })

  it('keeps a year funded after the investments run out while the income covers the expenses', () => {
    const { years, summary } = projectRetirement(
      inputs({
        years: 3,
        classes: stock(5_000),
        recurringCostAtStart: 20_000,
        incomeSources: [source(10_000), source(10_000, { type: 'rental' })],
      }),
    )
    expect(years.every((row) => row.funding.funded)).toBe(true)
    expect(summary.yearsFullyFunded).toBe(3)
    expect(summary.totalFundingShortfall).toBe(0)
  })

  it('does not mutate its inputs', () => {
    const copy = structuredClone(rich)
    projectRetirement(rich)
    expect(rich).toEqual(copy)
  })

  it('accepts external growth factors without changing the funding rules', () => {
    const normalized = normalizeRetirementInputs(
      inputs({ classes: stock(100_000), recurringCostAtStart: 10_000 }),
    )
    const { row } = retirementYearSettlement({
      inputs: normalized,
      year: 1,
      opening: openingState(normalized),
      growth: { classes: { stockMarket: 0.9 }, cash: 1 },
    })
    expect(row.investments.withdrawals).toBe(10_000)
    expect(row.investments.closing).toBeCloseTo(81_000)
  })
})

describe('summary', () => {
  it('reads the figures of the projection', () => {
    const { summary } = projectRetirement(
      inputs({
        years: 3,
        classes: stock(10_000, { dividendAtStart: 500 }),
        cash: { value: 2_000, returnPercent: 0 },
        recurringCostAtStart: 8_000,
      }),
    )
    expect(summary).toMatchObject({
      initialInvestmentPortfolio: 10_000,
      initialCashReserve: 2_000,
      initialIncome: 500,
      initialExpenses: 8_000,
      yearsFullyFunded: 1,
      totalYears: 3,
      firstGapYear: 2,
    })
    expect(summary.initialEffectiveWithdrawalRate).toBeCloseTo(0.75)
    // Years 1 and 2 sell 75 % and then all of what is left; year 3 has no portfolio to rate.
    expect(summary.averageEffectiveWithdrawalRate).toBeCloseTo(0.875)
    expect(summary.maximumEffectiveWithdrawalRate).toBeCloseTo(1)
    // Year 1 sells 75 % of the shares, so year 2 pays 125 and year 3 nothing.
    expect(summary.totalDividends).toBeCloseTo(625)
    expect(summary.totalInvestmentWithdrawals).toBeCloseTo(10_000)
    expect(summary.totalCashUsed).toBeCloseTo(2_000)
    expect(summary.totalFundingShortfall).toBeCloseTo(24_000 - 625 - 10_000 - 2_000)
    expect(summary.investmentsDepletedYear).toBe(2)
  })

  it('reports a not applicable rate for an empty portfolio and tells zero expenses apart', () => {
    const { years, summary } = projectRetirement(inputs({ years: 2 }))
    expect(years[0].funding.effectiveWithdrawalRate).toBeNull()
    expect(summary.expensesAreZero).toBe(true)
  })
})

describe('portfolio dividends', () => {
  it('are told apart from the dividends of an income source', () => {
    const row = first({
      classes: stock(100_000, { dividendAtStart: 2_000 }),
      incomeSources: [source(500, { type: 'dividends' })],
    })
    expect(row.income.portfolioDividends).toBeCloseTo(2_000)
    expect(row.income.netDividends).toBeCloseTo(2_500)
  })
})

describe('withdrawal rate indicators', () => {
  it('averages the years with a portfolio, those without sales included', () => {
    // Income covers the first year in full (rate 0); the second sells 20 000 of 100 000.
    const { years, summary } = projectRetirement(
      inputs({
        years: 2,
        classes: stock(100_000),
        recurringCostAtStart: 10_000,
        incomeSources: [source(10_000, { endYear: 2040 })],
      }),
    )
    expect(years.map(({ funding }) => funding.effectiveWithdrawalRate)).toEqual([0, 0.1])
    expect(summary.initialEffectiveWithdrawalRate).toBe(0)
    expect(summary.averageEffectiveWithdrawalRate).toBeCloseTo(0.05)
    expect(summary.maximumEffectiveWithdrawalRate).toBeCloseTo(0.1)
  })

  it('includes the sales above the target rate and leaves out dividends and cash', () => {
    const { years, summary } = projectRetirement(
      inputs({
        years: 1,
        classes: stock(100_000, { dividendAtStart: 1_000 }),
        cash: { value: 50_000, returnPercent: 0 },
        recurringCostAtStart: 30_000,
        targetWithdrawalRatePercent: 4,
      }),
    )
    expect(years[0].funding.effectiveWithdrawalRate).toBeCloseTo(0.04)
    expect(summary.averageEffectiveWithdrawalRate).toBeCloseTo(0.04)
    expect(summary.maximumEffectiveWithdrawalRate).toBeCloseTo(0.04)
  })

  it('is not applicable when no year has an opening portfolio', () => {
    const { summary } = projectRetirement(inputs({ years: 2, recurringCostAtStart: 1_000 }))
    expect(summary.initialEffectiveWithdrawalRate).toBeNull()
    expect(summary.averageEffectiveWithdrawalRate).toBeNull()
    expect(summary.maximumEffectiveWithdrawalRate).toBeNull()
  })
})

describe('validation', () => {
  it('rejects an unknown dividend mode and an out of range sensitivity', () => {
    expect(() => normalizeRetirementInputs(inputs({ dividendMode: 'x' }))).toThrow(RangeError)
    expect(() =>
      normalizeRetirementInputs(inputs({ dividendDownsideSensitivityPercent: 120 })),
    ).toThrow(RangeError)
  })

  it('rejects invalid inputs', () => {
    expect(() => normalizeRetirementInputs(inputs({ years: 0 }))).toThrow(RangeError)
    expect(() => normalizeRetirementInputs(inputs({ surplusDestination: 'x' }))).toThrow(RangeError)
    expect(() => normalizeRetirementInputs(inputs({ classes: stock(-1) }))).toThrow(RangeError)
    expect(() =>
      normalizeRetirementInputs(
        inputs({ incomeSources: [{ type: 'bonus', amount: 1, baseYear: 2040 }] }),
      ),
    ).toThrow(RangeError)
  })
})

describe('capital gains tax and the target withdrawal rate', () => {
  const taxed = (overrides = {}) => ({
    classes: stock(400_000, { costBasis: 200_000 }),
    recurringCostAtStart: 14_000,
    capitalGainsTaxPercent: 25,
    ...overrides,
  })

  it('sells the gross amount that leaves the net need (reference example)', () => {
    const row = first(taxed())
    const { investments } = row
    expect(investments.withdrawals).toBeCloseTo(16_000)
    expect(investments.costBasisSold).toBeCloseTo(8_000)
    expect(investments.realizedGains).toBeCloseTo(8_000)
    expect(investments.capitalGainsTax).toBeCloseTo(2_000)
    expect(investments.netWithdrawals).toBeCloseTo(14_000)
    expect(row.funding.shortfall).toBe(0)
    // Market value and basis fall by the same 4 %.
    expect(investments.closing).toBeCloseTo(384_000)
    expect(investments.costBasisClosing).toBeCloseTo(192_000)
    expect(row.investments.classes.stockMarket.closingShares).toBeCloseTo(0.96)
  })

  it('does not tax a sale at a loss and does not refund it', () => {
    const row = first(taxed({ classes: stock(100_000, { costBasis: 150_000 }) }))
    expect(row.investments.withdrawals).toBeCloseTo(14_000)
    expect(row.investments.realizedGains).toBeCloseTo(-7_000)
    expect(row.investments.capitalGainsTax).toBe(0)
    expect(row.investments.costBasisSold).toBeCloseTo(21_000)
  })

  it('taxes each class on its own gain without offsetting losses', () => {
    const row = first(
      taxed({
        classes: {
          stockMarket: { value: 100_000, capitalAppreciationPercent: 0, costBasis: 50_000 },
          crypto: { value: 100_000, capitalAppreciationPercent: 0, costBasis: 150_000 },
        },
        recurringCostAtStart: 20_000,
      }),
    )
    // Half of the sale comes from each class; only the stock market has a gain (50 %).
    const gross = 20_000 / (0.5 * (1 - 0.25 * 0.5) + 0.5)
    expect(row.investments.withdrawals).toBeCloseTo(gross)
    expect(row.investments.classes.stockMarket.capitalGainsTax).toBeCloseTo(
      gross * 0.5 * 0.5 * 0.25,
    )
    expect(row.investments.classes.crypto.capitalGainsTax).toBe(0)
    expect(row.investments.netWithdrawals).toBeCloseTo(20_000)
  })

  it('does not tax anything with a 0 % rate, and without a basis assumes no gain', () => {
    const none = first(taxed({ capitalGainsTaxPercent: 0 }))
    expect(none.investments.withdrawals).toBeCloseTo(14_000)
    expect(none.investments.capitalGainsTax).toBe(0)
    const noBasis = first(taxed({ classes: stock(400_000) }))
    expect(noBasis.investments.realizedGains).toBeCloseTo(0)
    expect(noBasis.investments.capitalGainsTax).toBe(0)
  })

  it('sells nothing when the income covers the expenses', () => {
    const row = first(taxed({ incomeSources: [source(20_000)] }))
    expect(row.investments.withdrawals).toBe(0)
    expect(row.investments.capitalGainsTax).toBe(0)
    expect(row.cash.used).toBe(0)
  })

  it('stays within the target rate and completes with cash', () => {
    const row = first(
      taxed({
        recurringCostAtStart: 30_000,
        capitalGainsTaxPercent: 0,
        targetWithdrawalRatePercent: 4,
        cash: { value: 50_000, returnPercent: 0 },
      }),
    )
    expect(row.investments.withdrawals).toBeCloseTo(16_000)
    expect(row.investments.grossAboveTarget).toBe(0)
    expect(row.cash.used).toBeCloseTo(14_000)
    expect(row.funding.effectiveWithdrawalRate).toBeCloseTo(0.04)
  })

  it('sells above the target when the cash is not enough, with its taxes', () => {
    const row = first(
      taxed({
        recurringCostAtStart: 40_000,
        targetWithdrawalRatePercent: 4,
        cash: { value: 5_000, returnPercent: 0 },
      }),
    )
    expect(row.investments.grossWithinTarget).toBeCloseTo(16_000)
    expect(row.cash.used).toBeCloseTo(5_000)
    // 40 000 - 14 000 net within target - 5 000 cash = 21 000 net => 24 000 gross (21 000 / 0.875).
    expect(row.investments.grossAboveTarget).toBeCloseTo(24_000)
    expect(row.investments.netWithdrawals).toBeCloseTo(35_000)
    expect(row.funding.shortfall).toBe(0)
    expect(row.funding.effectiveWithdrawalRate).toBeGreaterThan(0.04)
  })

  it('prefers the cash with a 0 % target rate', () => {
    const row = first(
      taxed({
        targetWithdrawalRatePercent: 0,
        cash: { value: 20_000, returnPercent: 0 },
      }),
    )
    expect(row.cash.used).toBeCloseTo(14_000)
    expect(row.investments.withdrawals).toBe(0)
    const more = first(
      taxed({
        targetWithdrawalRatePercent: 0,
        cash: { value: 4_000, returnPercent: 0 },
      }),
    )
    expect(more.cash.used).toBeCloseTo(4_000)
    expect(more.investments.netWithdrawals).toBeCloseTo(10_000)
  })

  it('records a shortfall only when investments, taxes and cash are exhausted', () => {
    const row = first(
      taxed({
        classes: stock(10_000, { costBasis: 0 }),
        recurringCostAtStart: 30_000,
        cash: { value: 5_000, returnPercent: 0 },
      }),
    )
    // The whole portfolio is a gain: 10 000 gross leaves 7 500 net.
    expect(row.investments.withdrawals).toBeCloseTo(10_000)
    expect(row.investments.netWithdrawals).toBeCloseTo(7_500)
    expect(row.cash.used).toBeCloseTo(5_000)
    expect(row.funding.shortfall).toBeCloseTo(17_500)
    expect(row.investments.closing).toBe(0)
    expect(row.investments.costBasisClosing).toBe(0)
  })

  it('raises the basis by what a surplus reinvests and leaves it alone with appreciation', () => {
    const { years } = projectRetirement(
      inputs({
        years: 2,
        classes: stock(100_000, { costBasis: 60_000, capitalAppreciationPercent: 10 }),
        incomeSources: [source(10_000)],
        surplusDestination: 'portfolio',
      }),
    )
    expect(years[0].investments.costBasisClosing).toBeCloseTo(70_000)
    expect(years[0].investments.closing).toBeCloseTo(110_000 + 10_000)
    expect(years[1].investments.costBasisOpening).toBeCloseTo(70_000)
  })

  it('reconciles value, basis and funding every year with taxes', () => {
    const { years } = projectRetirement(
      inputs(
        taxed({
          years: 25,
          classes: {
            stockMarket: {
              value: 300_000,
              costBasis: 120_000,
              capitalAppreciationPercent: 4,
              dividendAtStart: 6_000,
            },
            fixedIncome: {
              value: 100_000,
              costBasis: 90_000,
              capitalAppreciationPercent: 1,
              dividendAtStart: 3_000,
            },
          },
          recurringCostAtStart: 30_000,
          inflationAnnualPercent: 2,
          cash: { value: 20_000, returnPercent: 1 },
          targetWithdrawalRatePercent: 4,
        }),
      ),
    )
    for (const { investments, cash, funding, expenses } of years) {
      expect(investments.closing).toBeCloseTo(
        investments.opening -
          investments.withdrawals +
          investments.capitalAppreciation +
          investments.surplusInvested,
        6,
      )
      expect(investments.costBasisClosing).toBeCloseTo(
        investments.costBasisOpening - investments.costBasisSold + investments.surplusInvested,
        6,
      )
      expect(investments.withdrawals - investments.capitalGainsTax).toBeCloseTo(
        investments.netWithdrawals,
        6,
      )
      expect(
        funding.incomeUsed + investments.netWithdrawals + cash.used + funding.shortfall,
      ).toBeCloseTo(expenses.total, 6)
    }
  })

  it('rejects out-of-range tax and target inputs', () => {
    expect(() => normalizeRetirementInputs(inputs({ capitalGainsTaxPercent: 120 }))).toThrow(
      RangeError,
    )
    expect(() => normalizeRetirementInputs(inputs({ targetWithdrawalRatePercent: -1 }))).toThrow(
      RangeError,
    )
  })

  it('lets a policy choose the ceiling from the opening state only', () => {
    const normalized = normalizeRetirementInputs(
      inputs(taxed({ capitalGainsTaxPercent: 0, cash: { value: 50_000 } })),
    )
    const step = retirementYearSettlement({
      inputs: normalized,
      year: 1,
      opening: openingState(normalized),
      withdrawalPolicy: () => 0,
    })
    expect(step.row.investments.withdrawals).toBe(0)
    expect(step.row.cash.used).toBeCloseTo(14_000)
  })
})
