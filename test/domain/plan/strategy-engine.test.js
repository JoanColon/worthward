import { describe, expect, it } from 'vitest'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import {
  findFreedomMonth,
  prepareStrategy,
  projectStrategy,
  walkStrategy,
} from '../../../functions/shared/plan/strategy-engine.js'

// Expected figures: reference examples of `docs/plans/completed/dynamic-strategy-contract.md`, computed
// with arithmetic that does not use the application's code.
const strategy = ({ opening = {}, scenario = {}, linked = {} } = {}) => {
  const full = {
    allocation: { cash: 100, invest: 0, debt: 0 },
    investmentMix: { stockMarket: { allocation: 100 } },
    inflationAnnualPercent: 2,
    horizonYears: 20,
    cashTargetMonths: 12,
    freedDebtPayments: 'save',
    ...scenario,
  }
  return {
    opening,
    scenario: full,
    assumptions: resolveStrategyAssumptions({ scenario: full, linked }),
  }
}
const debt = (id, balance, annualInterestRate, monthlyPayment, linkedPayment = monthlyPayment) => ({
  id,
  balance,
  annualInterestRate,
  monthlyPayment,
  linkedPayment,
})
const E1 = strategy({
  opening: {
    ordinaryIncome: 4_000,
    costOfLife: 3_000,
    cash: 20_000,
    balances: { stockMarket: 100_000 },
    debts: [debt('mortgage', 100_000, 3, 600)],
  },
  scenario: { allocation: { cash: 20, invest: 60, debt: 20 } },
  linked: {
    stockMarket: { netYieldPercent: 2.25, reinvestmentPercent: 40, taxPercent: 25 },
    cash: { modelYieldPercent: 2 },
  },
})

describe('E1: a complete month', () => {
  const projection = projectStrategy(E1)
  const rows = {
    1: [
      4_000, 187.5, 33.03, 108.03, 4_112.5, 2_400, 600, 1_112.5, 101_069.87, 100_742.5, 20_255.53,
      99_427.5,
    ],
    2: [
      4_006.61, 189.51, 33.45, 109.26, 4_120.31, 2_403.96, 600, 1_116.35, 102_146.36, 101_488.11,
      20_512.25, 98_852.8,
    ],
    12: [
      4_073.27, 210.26, 37.78, 121.89, 4_199.43, 2_443.96, 600, 1_155.46, 113_282.42, 109_117.95,
      23_145.97, 92_983.04,
    ],
    120: [
      4_867.94, 533.27, 99.26, 312.57, 5_187.9, 2_920.76, 600, 1_667.14, 286_557.31, 215_167.63,
      60_531.4, 13_122.28,
    ],
    240: [
      5_933.99, 1_407.26, 260.69, 823.59, 6_778.34, 3_560.39, 0, 3_217.95, 755_971.66, 492_574,
      158_908.65, 0,
    ],
  }

  it.each(Object.entries(rows))('month %s', (month, expected) => {
    const { flow, balances, costBasis, cash, debt: owed } = projection.monthlyPoints[month]
    const actual = [
      flow.ordinaryIncome,
      flow.investmentIncome,
      flow.cashIncome,
      flow.directReinvestment,
      flow.availableIncome,
      flow.livingExpenses,
      flow.debtPayments,
      flow.savingsCapacity,
      balances.stockMarket,
      costBasis.stockMarket,
      cash,
      owed,
    ]
    actual.forEach((value, index) =>
      expect(Math.abs(value - expected[index]), `column ${index}`).toBeLessThan(0.0101),
    )
  })

  it('repays the mortgage in month 135', () => {
    expect(projection.debts.mortgage.payoffMonth).toBe(135)
  })

  it('taxes the dividend once: 250 gross, 62.50 of tax, 187.50 net', () => {
    expect(projection.monthlyPoints[1].flow.incomeTax).toBe(62.5)
  })

  it('starts from the current Cost of Life and Net Worth', () => {
    expect(projection.monthlyPoints[0]).toMatchObject({ costOfLife: 3_000, netWorth: 20_000 })
    expect(projection.monthlyPoints[1].netWorth).toBe(21_897.91)
  })

  it('reconciles Net Worth every month', () => {
    let previous = null
    walkStrategy(prepareStrategy(E1), {
      onMonth({ netWorth, flow }) {
        if (flow) {
          const change =
            flow.appreciation + flow.directReinvestment + flow.savingsCapacity + flow.debtPrincipal
          expect(netWorth - previous).toBeCloseTo(change, 6)
          expect(flow.toCash + flow.toInvestments + flow.toDebt).toBeCloseTo(
            flow.savingsCapacity,
            8,
          )
        }
        previous = netWorth
      },
    })
  })

  it('adds up the months of each year', () => {
    expect(projection.years).toHaveLength(20)
    const total = projection.monthlyPoints
      .slice(1, 13)
      .reduce((sum, { flow }) => sum + flow.savingsCapacity, 0)
    expect(projection.years[0].flow.savingsCapacity).toBeCloseTo(total, 0)
  })

  it('gives the same result with sampled factors that have no volatility', () => {
    const prepared = prepareStrategy(E1)
    const factors = Object.fromEntries(
      Object.entries(prepared.classRates).map(([id, { growthFactor }]) => [id, growthFactor]),
    )
    const finalNetWorth = (options) => {
      let value
      walkStrategy(prepared, { ...options, onMonth: ({ netWorth }) => (value = netWorth) })
      return value
    }
    expect(finalNetWorth({ growthFactorsForMonth: () => factors })).toBe(finalNetWorth({}))
  })
})

describe('E2: a deficit has a date', () => {
  const projection = (ordinaryIncomeGrowthPercent) =>
    projectStrategy(
      strategy({
        opening: {
          ordinaryIncome: 4_000,
          costOfLife: 3_600,
          debts: [debt('loan', 1e7, 0, 600)],
        },
        scenario: { horizonYears: 25, ordinaryIncomeGrowthPercent },
      }),
    )

  it('stops at the last viable month', () => {
    const { viability, monthlyPoints, points, years, deficitFlow } = projection(1)
    expect(viability).toEqual({ viableThroughMonth: 183, firstDeficitMonth: 184, deficit: 2.2 })
    expect(monthlyPoints.at(-1)).toMatchObject({ month: 183, flow: { savingsCapacity: 0.63 } })
    expect(points.at(-1).month).toBe(183)
    expect(years.at(-1)).toMatchObject({ year: 16, months: 3 })
    expect(deficitFlow.savingsCapacity).toBe(-2.2)
  })

  it('stays viable when income follows inflation', () => {
    const { viability, monthlyPoints } = projection(2)
    expect(viability.firstDeficitMonth).toBeNull()
    expect(monthlyPoints[241].flow.savingsCapacity).toBe(885.95)
  })

  it('accepts zero savings and rejects a deficit from the first month', () => {
    const flat = (ordinaryIncome) =>
      projectStrategy(
        strategy({
          opening: { ordinaryIncome, costOfLife: 1_000 },
          scenario: { inflationAnnualPercent: 0, horizonYears: 1 },
        }),
      ).viability.viableThroughMonth
    expect(flat(1_000)).toBe(12)
    expect(flat(999)).toBe(0)
  })
})

describe('E3: released installments', () => {
  const project = (freedDebtPayments, scenario = {}) =>
    projectStrategy(
      strategy({
        opening: {
          ordinaryIncome: 4_000,
          costOfLife: 3_400,
          debts: [debt('car', 1_200, 6, 300), debt('mortgage', 50_000, 3, 600)],
        },
        scenario: { ordinaryIncomeGrowthPercent: 0, freedDebtPayments, ...scenario },
      }),
    )
  const flows = ({ monthlyPoints }, month) => {
    const { debtPayments, livingExpenses, savingsCapacity } = monthlyPoints[month].flow
    return [debtPayments, livingExpenses, savingsCapacity]
  }

  it('saves each one as soon as its debt is repaid, without waiting for the others', () => {
    const projection = project('save')
    expect(projection.debts.car.payoffMonth).toBe(5)
    expect(flows(projection, 4)).toEqual([900, 2_512.41, 587.59])
    expect(flows(projection, 5)).toEqual([615.23, 2_516.56, 868.21])
    expect(flows(projection, 6)).toEqual([600, 2_520.71, 879.29])
  })

  it('spends it at its amount and inflates it from then on', () => {
    const projection = project('spend')
    expect(flows(projection, 5)).toEqual([615.23, 2_801.33, 583.44])
    expect(flows(projection, 6)).toEqual([600, 2_820.71, 579.29])
    expect(flows(projection, 17)).toEqual([600, 2_872.38, 527.62])
  })

  it('also sends the saved installment to the other debts, by the allocation', () => {
    const projection = project('save', { allocation: { cash: 40, invest: 40, debt: 20 } })
    expect(projection.debts.car.payoffMonth).toBe(3)
    expect(projection.monthlyPoints[5].flow).toMatchObject({
      savingsCapacity: 883.44,
      toDebt: 176.69,
    })
  })

  it('never releases an installment without a linked expense, but amortizes its debt', () => {
    const projection = projectStrategy(
      strategy({
        opening: {
          ordinaryIncome: 2_000,
          costOfLife: 1_000,
          debts: [debt('car', 600, 0, 300, 0)],
        },
        scenario: { inflationAnnualPercent: 0, horizonYears: 1 },
      }),
    )
    expect(projection.debts.car.payoffMonth).toBe(2)
    expect(flows(projection, 1)).toEqual([0, 1_000, 1_000])
    expect(flows(projection, 3)).toEqual([0, 1_000, 1_000])
  })

  it('keeps in Living Expenses what the linked expense has beyond the installment', () => {
    const projection = projectStrategy(
      strategy({
        opening: {
          ordinaryIncome: 2_000,
          costOfLife: 1_000,
          debts: [debt('m', 9_000, 0, 300, 340)],
        },
        scenario: { inflationAnnualPercent: 0, horizonYears: 1 },
      }),
    )
    expect(flows(projection, 1)).toEqual([300, 700, 1_000])
  })
})

describe('a last installment above the regular one', () => {
  // 12 payments of 1,000 are left for 12,900: the last one settles 1,900.
  const last = (ordinaryIncome, cash, options) =>
    projectStrategy(
      strategy({
        opening: {
          ordinaryIncome,
          costOfLife: 2_000,
          cash,
          debts: [{ ...debt('loan', 12_900, 0, 1_000), remainingPayments: 12 }],
        },
        scenario: { horizonYears: 2, inflationAnnualPercent: 0 },
      }),
      options,
    )

  it('takes the difference from the savings of the month', () => {
    const { monthlyPoints, debts } = last(3_000, 0)
    expect(monthlyPoints[12]).toMatchObject({ cash: 11_100, debt: 0, netWorth: 11_100 })
    expect(monthlyPoints[12].flow).toMatchObject({
      savingsCapacity: 1_000,
      debtPayments: 1_000,
      debtPrincipal: 1_000,
      toDebt: 900,
      toCash: 100,
    })
    expect(debts.loan.payoffMonth).toBe(12)
  })

  it('takes from Cash what the savings do not cover, and the plan stays viable', () => {
    const { monthlyPoints, viability } = last(2_000, 5_000)
    expect(monthlyPoints[12]).toMatchObject({ cash: 4_100, debt: 0 })
    expect(viability.firstDeficitMonth).toBeNull()
  })

  it('keeps owing what neither of them covers', () => {
    const { monthlyPoints, debts } = last(2_000, 500)
    expect(monthlyPoints[12]).toMatchObject({ cash: 0, debt: 400 })
    expect(monthlyPoints[13].debt).toBe(0)
    expect(debts.loan.payoffMonth).toBe(13)
  })

  it('also pays it in the line without a strategy', () => {
    const { monthlyPoints } = last(2_000, 5_000, { allocateSavings: false })
    expect(monthlyPoints[12]).toMatchObject({ cash: 4_100, debt: 0 })
  })
})

describe('returns', () => {
  const grow = (own, options = {}) =>
    projectStrategy(
      strategy({
        opening: { balances: { stockMarket: 100_000 }, ...options.opening },
        scenario: {
          horizonYears: 1,
          inflationAnnualPercent: 0,
          assumptions: { stockMarket: own },
          allocation: { cash: 100, invest: 0, debt: 0 },
        },
      }),
    ).monthlyPoints[12]

  it('E4: compounds 4% plus 3% reinvested to 7.15%, and 5% plus 3% to 8.18%', () => {
    expect(grow({ appreciationPercent: 4, grossYieldPercent: 3 }).netWorth).toBeCloseTo(
      107_152.8,
      1,
    )
    expect(grow({ appreciationPercent: 5, grossYieldPercent: 3 }).netWorth).toBeCloseTo(
      108_180.54,
      1,
    )
  })

  it('takes the available income out of the position instead of counting it twice', () => {
    const point = grow({ appreciationPercent: 0, grossYieldPercent: 3, reinvestmentPercent: 0 })
    expect(point.balances.stockMarket).toBe(100_000)
    expect(point.cash).toBe(3_000)
  })

  it('raises the cost basis with reinvested income, not with appreciation', () => {
    expect(grow({ appreciationPercent: 5 }).costBasis.stockMarket).toBe(100_000)
    expect(
      grow({ appreciationPercent: 0, grossYieldPercent: 12, incomeTaxPercent: 50 }).costBasis
        .stockMarket,
    ).toBeCloseTo(106_167.78, 1)
  })

  it('makes 2% on a Cash account exactly 2% after a year', () => {
    const { monthlyPoints } = projectStrategy(
      strategy({ opening: { cash: 100_000 }, linked: { cash: { modelYieldPercent: 2 } } }),
    )
    expect(monthlyPoints[12].cash).toBe(102_000)
    expect(monthlyPoints[120].cash).toBeCloseTo(121_899.44, 2)
  })

  it('makes 7% of appreciation exactly 7% after a year', () => {
    expect(grow({}).balances.stockMarket).toBe(107_000)
  })

  it('treats a negative Cash return as a loss', () => {
    const projection = projectStrategy(
      strategy({
        opening: { cash: 1_000 },
        scenario: { horizonYears: 1 },
        linked: { cash: { lossPercent: -10 } },
      }),
    )
    expect(projection.monthlyPoints[12].cash).toBe(900)
    expect(projection.viability.firstDeficitMonth).toBeNull()
  })

  it('values modeled properties by their model and only the rest by the scenario', () => {
    const modeledRealEstate = Array.from({ length: 13 }, (_, month) => 100_000 + month * 100)
    const projection = projectStrategy(
      strategy({
        opening: { balances: { realEstate: 150_000 }, modeledRealEstate },
        scenario: { horizonYears: 1, assumptions: { realEstate: { appreciationPercent: 10 } } },
      }),
    )
    expect(projection.monthlyPoints[12].balances.realEstate).toBeCloseTo(101_200 + 55_000, 2)
  })
})

describe('results', () => {
  it('compares nominal wealth with the nominal Cost of Life of the same moment', () => {
    const { monthlyPoints } = projectStrategy(
      strategy({
        opening: {
          ordinaryIncome: 1_000,
          costOfLife: 1_000,
          cash: 12_000,
          balances: { stockMarket: 12_000, businessEquity: 50_000 },
        },
        scenario: { horizonYears: 1, assumptions: { stockMarket: { appreciationPercent: 0 } } },
      }),
    )
    // Business Equity does not pay the Cost of Life.
    expect(monthlyPoints[0]).toMatchObject({ freedomYears: 2, safetyMonths: 12 })
    expect(monthlyPoints[12]).toMatchObject({ costOfLife: 1_020, freedomYears: 1.96 })
    expect(findFreedomMonth(monthlyPoints, 2)).toBe(0)
    expect(findFreedomMonth(monthlyPoints, 3)).toBeNull()
  })

  it('has no coverage without a Cost of Life: undefined, not zero', () => {
    const { monthlyPoints, cashTargetMonth } = projectStrategy(
      strategy({
        opening: { ordinaryIncome: 1_000, costOfLife: 0, cash: 12_000 },
        scenario: { horizonYears: 1 },
      }),
    )
    for (const point of [monthlyPoints[0], monthlyPoints.at(-1)]) {
      expect(point).toMatchObject({ freedomYears: null, safetyMonths: null })
    }
    expect(findFreedomMonth(monthlyPoints, 1)).toBeNull()
    expect(cashTargetMonth).toBeNull()
  })

  it('keeps the flows and leaves the savings out in the line without a strategy', () => {
    const baseline = projectStrategy(E1, { allocateSavings: false })
    const first = baseline.monthlyPoints[1]
    expect(first.flow.savingsCapacity).toBe(1_112.5)
    expect(first.flow).toMatchObject({ toCash: 0, toInvestments: 0, toDebt: 0 })
    expect(first.netWorth).toBeCloseTo(21_897.91 - 1_112.5, 2)
  })

  it('separates what saving adds: 1,000 a month for ten years without returns', () => {
    const options = strategy({
      opening: { ordinaryIncome: 3_000, costOfLife: 2_000, balances: { stockMarket: 100_000 } },
      scenario: {
        allocation: { cash: 0, invest: 100, debt: 0 },
        assumptions: { stockMarket: { appreciationPercent: 0 } },
        inflationAnnualPercent: 0,
        horizonYears: 10,
      },
    })
    expect(projectStrategy(options).monthlyPoints[120].netWorth).toBe(220_000)
    const without = projectStrategy(options, { allocateSavings: false })
    expect(without.monthlyPoints[120].netWorth).toBe(100_000)
  })

  it('keeps the balance of a debt whose installment does not cover its interest', () => {
    const projection = projectStrategy(
      strategy({
        opening: { ordinaryIncome: 500, costOfLife: 500, debts: [debt('bad', 100_000, 12, 100)] },
        scenario: { horizonYears: 1 },
      }),
    )
    expect(projection.failedDebts.map(({ id }) => id)).toEqual(['bad'])
    expect(projection.monthlyPoints[12].netWorth).toBe(-100_000)
    expect(projection.monthlyPoints[1].flow.livingExpenses).toBe(500)
  })
})
