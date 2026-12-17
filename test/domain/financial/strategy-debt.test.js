import { describe, expect, it } from 'vitest'
import {
  calculateStrategyNetWorthProjection,
  findCoverageTargetMonth,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { simulateMonteCarlo } from '../../../functions/shared/plan/monte-carlo.js'
import {
  investmentTypeDefinitions,
  normalizeStrategyForOptions,
} from '../../../functions/shared/plan/what-if.js'
import {
  selectStrategyDebt,
  strategyDebtInput,
  strategyDebtsForPositions,
} from '../../../src/domain/financial/calculation-context.js'

const zero = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 0]))

// Zero returns, so every balance is exactly the sum of what was contributed to it.
function options({ debt, allocation = { cash: 10, invest: 65, debt: 25 }, debtAvailable = true }) {
  return {
    startingPosition: { cash: 0, investmentBalances: {} },
    scenario: {
      allocation,
      investmentMix: { stockMarket: { allocation: 100 } },
      investmentReturns: zero,
      investmentVolatilities: zero,
      cashAnnualReturnPercent: 0,
      inflationAnnualPercent: 0,
      horizonYears: 1,
    },
    simulatedMonthlySavings: 1_000,
    simulatedMonthlyCost: 1_000,
    debtAvailable,
    debt,
    asOfDate: '2026-01-01',
  }
}

const at = (input, month) => simulateAllocationStrategy(input).strategy.monthlyPoints[month]

describe('Your Strategy debt allocation', () => {
  it('keeps the debt share out of cash and investments while there is a balance', () => {
    const input = options({ debt: { balance: 100_000, model: null } })
    expect(at(input, 12)).toMatchObject({ cash: 1_200, investmentValue: 7_800 })
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(3_000)
  })

  it('splits only the remainder in the payoff month of an unmodeled debt', () => {
    const input = options({ debt: { balance: 600, model: null } })
    expect(at(input, 2)).toMatchObject({ cash: 200, investmentValue: 1_300 })
    // Month 3: 100 finishes the debt and the other 150 is split 10:65.
    expect(at(input, 3)).toMatchObject({ cash: 320, investmentValue: 2_080 })
  })

  it('splits the debt share between cash and investments in their own ratio after payoff', () => {
    const input = options({ debt: { balance: 500, model: null } })
    const before = at(input, 2)
    const after = at(input, 3)
    expect(after.cash - before.cash).toBeCloseTo(133.33, 1)
    expect(after.investmentValue - before.investmentValue).toBeCloseTo(866.67, 1)
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(500)
  })

  it('takes the payoff month from the amortization schedule when the debt is modeled', () => {
    const model = { annualInterestRate: 0, monthlyPayment: 750 }
    // 750 regular + 250 extra clears 3,000 in three months; the balance alone would need twelve.
    const input = options({ debt: { balance: 3_000, model } })
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(750)
    expect(at(input, 4).cash - at(input, 3).cash).toBeCloseTo(133.33, 1)
  })

  it('falls back to the balance when the model cannot be amortized', () => {
    const model = { annualInterestRate: 50, monthlyPayment: 1 }
    const input = options({ debt: { balance: 1_000_000, model } })
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(3_000)
  })

  it('sends everything to cash after payoff when the whole allocation was debt', () => {
    const input = options({
      allocation: { cash: 0, invest: 0, debt: 100 },
      debt: { balance: 2_000, model: null },
    })
    expect(at(input, 2)).toMatchObject({ cash: 0, investmentValue: 0 })
    expect(at(input, 3)).toMatchObject({ cash: 1_000, investmentValue: 0 })
  })

  it('treats a workspace without debt like a debt already paid off', () => {
    expect(
      normalizeStrategyForOptions({ cash: 10, invest: 65, debt: 25 }, { debt: false }),
    ).toEqual({ cash: 13.33, invest: 86.67, debt: 0 })
    expect(normalizeStrategyForOptions({ cash: 0, invest: 0, debt: 100 }, { debt: false })).toEqual(
      { cash: 100, invest: 0, debt: 0 },
    )
  })

  it('runs Monte Carlo through the same payoff rule', () => {
    const input = options({ debt: { balance: 500, model: null } })
    const deterministic = simulateAllocationStrategy(input).strategy
    const result = simulateMonteCarlo({ ...input, simulations: 5 })
    expect(result.contributions).toBe(deterministic.investmentContributions)
    expect(result.years.at(-1).nominal.p50).toBeCloseTo(deterministic.investmentValue, 2)
  })

  it('does not count principal repayment as investable wealth for Freedom', () => {
    const wealth = {
      currentNetInvestableWealth: 0,
      currentGrossInvestableWealth: 0,
      currentPeriodCost: 12_000,
      target: 0.5,
    }
    const reached = (balance) =>
      findCoverageTargetMonth({
        ...wealth,
        monthlyPoints: simulateAllocationStrategy(options({ debt: { balance, model: null } }))
          .strategy.monthlyPoints,
      })
    expect(reached(100_000)).toBe(8)
    expect(reached(250)).toBe(7)
  })
})

describe('Your Strategy net worth with an unmodeled debt', () => {
  const point = (month) => ({
    month,
    cash: 0,
    investmentValue: 0,
    investmentBalances: {},
    investmentContributionBalances: {},
  })
  const project = (extra) =>
    calculateStrategyNetWorthProjection({
      currentNetWorth: -8_000,
      currentAssets: 0,
      currentLiabilities: 8_000,
      strategy: { points: [point(0), point(12), point(24)] },
      monthlyDebtContribution: 500,
      debtBalance: 8_000,
      selectedDebtId: 'car',
      ...extra,
    }).points

  it('reduces the balance by the extra payment and stops at zero', () => {
    expect(project({}).map(({ value }) => value)).toEqual([-8_000, -2_000, 0])
  })

  it('does not apply the payment twice to a modeled mortgage', () => {
    const mortgages = [
      { id: 'car', currentBalance: 8_000, annualInterestRate: 0, monthlyPayment: 100 },
    ]
    expect(project({ mortgages, asOfDate: '2026-01-01' })[1].value).toBe(-800)
  })
})

describe('Your Strategy debt selection', () => {
  const positions = [
    { id: 'car', categoryId: 'car_loan', balance: 9_000, name: 'Car' },
    { id: 'home', categoryId: 'mortgage', balance: 5_000, name: 'Home' },
  ]
  const mortgage = {
    id: 'home',
    categoryId: 'mortgage',
    detail: {
      mortgage: { amortizationType: 'french', annualInterestRate: 2, monthlyPayment: 400 },
    },
  }
  const debts = strategyDebtsForPositions(positions, [mortgage])

  it('offers modeled and unmodeled debts', () => {
    expect(debts.map(({ id }) => id)).toEqual(['home', 'car'])
  })

  it('honours the saved debt and otherwise prefers a modeled one', () => {
    expect(selectStrategyDebt(debts, 'car').id).toBe('car')
    expect(selectStrategyDebt(debts, 'gone').id).toBe('home')
    expect(selectStrategyDebt([], 'car')).toBeNull()
  })

  it('describes the debt for the simulation', () => {
    expect(strategyDebtInput(selectStrategyDebt(debts, 'home'))).toEqual({
      balance: 5_000,
      model: { annualInterestRate: 2, monthlyPayment: 400 },
    })
    expect(strategyDebtInput(selectStrategyDebt(debts, 'car'))).toEqual({
      balance: 9_000,
      model: null,
    })
    expect(strategyDebtInput(null)).toBeNull()
  })
})
