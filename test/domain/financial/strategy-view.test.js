import { describe, expect, it } from 'vitest'
import {
  alignedPoints,
  currentStrategyFlow,
  findNetWorthMonth,
  strategyGrowth,
  strategyNetWorthBreakdown,
} from '../../../src/domain/financial/strategy-view.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'

function strategy({ opening = {}, scenario = {}, linked = {} } = {}) {
  const full = {
    allocation: { cash: 40, invest: 60, debt: 0 },
    investmentMix: { stockMarket: { allocation: 75 }, businessEquity: { allocation: 25 } },
    inflationAnnualPercent: 0,
    horizonYears: 2,
    ...scenario,
  }
  return {
    opening: {
      ordinaryIncome: 3_000,
      costOfLife: 2_000,
      cash: 10_000,
      balances: { stockMarket: 50_000, realEstate: 80_000 },
      otherNetWorth: 95_000,
      ...opening,
    },
    scenario: full,
    assumptions: resolveStrategyAssumptions({ scenario: full, linked }),
  }
}
const zero = { appreciationPercent: 0 }

describe('figures of a strategy projection', () => {
  it('splits a balance into what it started with, what was saved and what it earned', () => {
    const projection = projectStrategy(
      strategy({
        scenario: { assumptions: { stockMarket: zero, realEstate: zero, businessEquity: zero } },
        linked: { cash: { modelYieldPercent: 0 } },
      }),
    )
    const { cash, availableWealth } = strategyGrowth(projection, {
      businessEquity: { allocation: 25 },
    })
    // 1,000 a month for 24 months: 40% to Cash, and 45% to what Available Wealth counts.
    expect(cash).toMatchObject({
      starting: 10_000,
      projected: 19_600,
      contributions: 9_600,
      growth: 0,
    })
    expect(availableWealth).toMatchObject({ starting: 140_000, contributions: 20_400, growth: 0 })
    expect(availableWealth.projected).toBe(160_400)
  })

  it('splits every point of Net Worth into parts that add up to it', () => {
    const other = { realEstate: Array(25).fill(150_000), assets: 5_000, liabilities: 60_000 }
    for (const point of projectStrategy(strategy()).points) {
      const parts = strategyNetWorthBreakdown(point, other)
      const total = Object.values(parts).reduce((sum, value) => sum + value, 0)
      expect(total).toBeCloseTo(point.netWorth, 1)
    }
  })

  it('reads the savings of today, also when they are negative', () => {
    expect(currentStrategyFlow(projectStrategy(strategy())).savingsCapacity).toBe(1_000)
    const deficit = projectStrategy(strategy({ opening: { costOfLife: 3_200 } }))
    expect(currentStrategyFlow(deficit).savingsCapacity).toBe(-200)
  })

  it('aligns the line without a strategy and leaves it empty once it is not viable', () => {
    const points = [{ month: 0 }, { month: 7 }, { month: 12 }]
    const line = { monthlyPoints: Array.from({ length: 9 }, (_, month) => ({ cash: month * 10 })) }
    expect(alignedPoints(points, line, ({ cash }) => cash)).toEqual([
      { month: 0, value: 0 },
      { month: 7, value: 70 },
      { month: 12, value: null },
    ])
  })

  it('finds the month of a Net Worth milestone', () => {
    const points = [-5, 0, 100, 1_000].map((netWorth, month) => ({ month, netWorth }))
    expect(findNetWorthMonth(points, { id: 'net_worth_positive', target: 0 })).toBe(2)
    expect(findNetWorthMonth(points, { id: 'net_worth_1000', target: 1_000 })).toBe(3)
    expect(findNetWorthMonth(points, { id: 'net_worth_2000', target: 2_000 })).toBeNull()
  })
})
