import { describe, expect, it } from 'vitest'
import {
  calculateStrategyNetWorthProjection,
  resolveFreedInstallments,
  strategyMonthlyCosts,
  findCoverageTargetMonth,
  simulateAllocationStrategy,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
import { simulateMonteCarlo } from '../../../functions/shared/plan/monte-carlo.js'
import {
  investmentTypeDefinitions,
  normalizeStrategyForOptions,
} from '../../../functions/shared/plan/what-if.js'
import {
  strategyDebtInput,
  strategyDebtsForPositions,
  strategyEligibleDebts,
} from '../../../src/domain/financial/calculation-context.js'

const zero = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, 0]))

// Zero returns, so every balance is exactly the sum of what was contributed to it.
function options({ debts, allocation = { cash: 10, invest: 65, debt: 25 } }) {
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
    debts,
  }
}

// A zero-interest debt, so its balance falls by exactly what is paid.
const debt = (balance, monthlyPayment, extra = {}) => ({
  id: 'debt',
  balance,
  annualInterestRate: 0,
  monthlyPayment,
  ...extra,
})

const at = (input, month) => simulateAllocationStrategy(input).strategy.monthlyPoints[month]

describe('Your Strategy debt allocation', () => {
  it('keeps the debt share out of cash and investments while there is a balance', () => {
    const input = options({ debts: [debt(100_000, 100)] })
    expect(at(input, 12)).toMatchObject({ cash: 1_200, investmentValue: 7_800 })
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(3_000)
  })

  it('pays only what is pending in the payoff month and splits the rest', () => {
    // Month 1: 100 regular + 250 extra leave 250. Month 2: 100 regular, and the last 150 of extra.
    const input = options({ debts: [debt(600, 100)] })
    expect(at(input, 1)).toMatchObject({ cash: 100, investmentValue: 650 })
    expect(at(input, 2).cash).toBeCloseTo(213.33, 1)
    expect(at(input, 2).investmentValue).toBeCloseTo(1_386.67, 1)
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(400)
    // Once repaid, the whole debt share goes to cash and investments in their own ratio.
    expect(at(input, 3).cash - at(input, 2).cash).toBeCloseTo(133.33, 1)
    expect(at(input, 3).investmentValue - at(input, 2).investmentValue).toBeCloseTo(866.67, 1)
  })

  it('moves the extra payment to the next debt when one is repaid', () => {
    const input = options({
      debts: [
        debt(300, 100, { id: 'first', annualInterestRate: 5 }),
        debt(100_000, 100, { id: 'second' }),
      ],
    })
    // Nothing is released while any debt is left: the debt share keeps paying the second one.
    expect(simulateAllocationStrategy(input).strategy.debtContributions).toBe(3_000)
    expect(at(input, 12)).toMatchObject({ cash: 1_200, investmentValue: 7_800 })
  })

  it('sends everything to cash after payoff when the whole allocation was debt', () => {
    const input = options({
      allocation: { cash: 0, invest: 0, debt: 100 },
      debts: [debt(2_000, 500)],
    })
    expect(at(input, 1)).toMatchObject({ cash: 0, investmentValue: 0 })
    // The regular installment alone repays the rest in month 2: no extra is needed.
    expect(at(input, 2)).toMatchObject({ cash: 1_000, investmentValue: 0 })
    expect(at(input, 3)).toMatchObject({ cash: 2_000, investmentValue: 0 })
  })

  it('conserves the money: contributions plus debt payments equal the savings', () => {
    const input = options({ debts: [debt(600, 100)] })
    const strategy = simulateAllocationStrategy(input).strategy
    expect(strategy.contributions + strategy.debtContributions).toBeCloseTo(12_000, 2)
  })

  it('treats a debt that cannot be amortized like no debt', () => {
    const input = options({ debts: [debt(1_000_000, 1, { annualInterestRate: 50 })] })
    const { strategy, allocation } = simulateAllocationStrategy(input)
    expect(allocation.debt).toBe(0)
    expect(strategy.debtContributions).toBe(0)
    expect(strategy.contributions).toBeCloseTo(12_000, 2)
  })

  it('treats a workspace without debt like a debt already paid off', () => {
    expect(
      normalizeStrategyForOptions({ cash: 10, invest: 65, debt: 25 }, { debt: false }),
    ).toEqual({ cash: 13.33, invest: 86.67, debt: 0 })
    expect(normalizeStrategyForOptions({ cash: 0, invest: 0, debt: 100 }, { debt: false })).toEqual(
      { cash: 100, invest: 0, debt: 0 },
    )
    expect(simulateAllocationStrategy(options({ debts: [] })).allocation.debt).toBe(0)
  })

  it('runs Monte Carlo through the same repayment plan', () => {
    const input = options({ debts: [debt(500, 100)] })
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
        monthlyPoints: simulateAllocationStrategy(options({ debts: [debt(balance, 100)] })).strategy
          .monthlyPoints,
      })
    expect(reached(100_000)).toBe(8)
    expect(reached(250)).toBe(7)
  })
})

describe('Your Strategy installments of repaid debts', () => {
  const withMode = (mode, debts = [debt(600, 100)]) => ({
    ...options({ debts }),
    scenario: { ...options({ debts }).scenario, freedDebtPayments: mode },
  })
  const run = (mode, debts) => simulateAllocationStrategy(withMode(mode, debts))

  it('keeps Cost of Life and savings when the scenario spends them', () => {
    const { strategy, monthlyCosts } = run('spend')
    expect(monthlyCosts.every((cost) => cost === 1_000)).toBe(true)
    expect(strategy.contributions + strategy.debtContributions).toBeCloseTo(12_000, 2)
  })

  it('saves the installments from the month after the last debt is repaid', () => {
    // The debt is repaid in month 2: from month 3 its 100 a month are no longer Cost of Life.
    const { strategy, monthlyCosts } = run('save')
    expect(monthlyCosts.slice(0, 4)).toEqual([1_000, 1_000, 1_000, 900])
    expect(strategy.monthlyPoints[3].monthlyCost).toBe(900)
    // 10 months of 100 more are saved, split between cash and investments in their own ratio.
    expect(strategy.contributions + strategy.debtContributions).toBeCloseTo(13_000, 2)
    const spent = run('spend').strategy
    expect(strategy.cash - spent.cash).toBeCloseTo(1_000 * (10 / 75), 1)
    expect(strategy.investmentValue - spent.investmentValue).toBeCloseTo(1_000 * (65 / 75), 1)
  })

  it('waits until every debt is repaid', () => {
    const debts = [debt(300, 100, { id: 'short' }), debt(100_000, 100, { id: 'long' })]
    const { monthlyCosts } = run('save', debts)
    expect(monthlyCosts.every((cost) => cost === 1_000)).toBe(true)
  })

  it('does nothing without debts', () => {
    expect(run('save', []).monthlyCosts.every((cost) => cost === 1_000)).toBe(true)
  })

  it('lowers the cash target with the Cost of Life', () => {
    const { strategy } = run('save')
    expect(strategy.initialCashTarget).toBe(12_000)
    expect(strategy.cashTarget).toBe(10_800)
  })

  it('first covers a savings deficit with the freed installments', () => {
    const plan = { allPaidMonth: 4, installmentTotal: 300 }
    expect(
      resolveFreedInstallments({
        debtPlan: plan,
        mode: 'save',
        monthlyCost: 1_000,
        savingsCapacity: 500,
      }),
    ).toEqual({ fromMonth: 5, monthlyCostReduction: 300, monthlySavings: 300 })
    expect(
      resolveFreedInstallments({
        debtPlan: plan,
        mode: 'save',
        monthlyCost: 1_000,
        savingsCapacity: -200,
      }),
    ).toEqual({ fromMonth: 5, monthlyCostReduction: 300, monthlySavings: 100 })
  })

  it('never takes more than the Cost of Life and ignores the other modes', () => {
    const plan = { allPaidMonth: 1, installmentTotal: 5_000 }
    expect(
      resolveFreedInstallments({
        debtPlan: plan,
        mode: 'save',
        monthlyCost: 1_000,
        savingsCapacity: 0,
      }).monthlyCostReduction,
    ).toBe(1_000)
    expect(
      resolveFreedInstallments({ debtPlan: plan, mode: 'spend', monthlyCost: 1_000 }),
    ).toBeNull()
    expect(resolveFreedInstallments({ debtPlan: { allPaidMonth: null }, mode: 'save' })).toBeNull()
    expect(strategyMonthlyCosts({ monthlyCost: 100, months: 2 })).toEqual([100, 100, 100])
  })

  it('moves the Freedom month earlier because Cost of Life is lower', () => {
    const wealth = {
      currentNetInvestableWealth: 0,
      currentGrossInvestableWealth: 0,
      currentPeriodCost: 12_000,
      target: 0.9,
    }
    const reached = (mode) => {
      const { strategy, monthlyCosts } = run(mode)
      return findCoverageTargetMonth({
        ...wealth,
        monthlyPoints: strategy.monthlyPoints,
        periodCosts: monthlyCosts.map((cost) => cost * 12),
      })
    }
    expect(reached('save')).toBeLessThan(reached('spend'))
  })
})

describe('Your Strategy net worth with several debts', () => {
  const point = (month) => ({
    month,
    cash: 0,
    investmentValue: 0,
    investmentBalances: {},
    investmentContributionBalances: {},
  })
  const project = (debts, monthlyExtraPayment = 0) =>
    calculateStrategyNetWorthProjection({
      currentNetWorth: -9_000,
      currentAssets: 0,
      currentLiabilities: 9_000,
      strategy: { points: [point(0), point(12), point(24)] },
      debtPlan: buildDebtPayoffPlan({ debts, monthlyExtraPayment, months: 24 }),
    }).points.map(({ value }) => value)

  it('repays them with their regular installments', () => {
    expect(project([debt(9_000, 500)])).toEqual([-9_000, -3_000, 0])
  })

  it('moves the extra payment to the next debt, so no debt is repaid twice', () => {
    const debts = [debt(3_000, 100, { id: 'first' }), debt(6_000, 100, { id: 'second' })]
    // 200 of installments plus 300 of extra a month. The first debt is repaid in month 8 and its
    // installment stops, so 5,600 are repaid in the first year and the rest later.
    expect(project(debts, 300)).toEqual([-9_000, -3_400, 0])
  })

  it('keeps the debts outside the plan at their balance', () => {
    // 9,000 of liabilities, of which only 6,000 are in the plan.
    expect(project([debt(6_000, 500)])).toEqual([-9_000, -3_000, -3_000])
  })
})

describe('Your Strategy debt eligibility', () => {
  const positions = [
    { id: 'car', categoryId: 'car_loan', balance: 9_000, name: 'Car' },
    { id: 'home', categoryId: 'mortgage', balance: 5_000, name: 'Home' },
    { id: 'card', categoryId: 'credit_card_debt', balance: 1_000, name: 'Card' },
    { id: 'friend', categoryId: 'other_debt', balance: 700, name: 'Friend' },
    { id: 'paid', categoryId: 'personal_loan', balance: 0, name: 'Paid' },
  ]
  const model = (id, categoryId, annualInterestRate, monthlyPayment = 400) => ({
    id,
    categoryId,
    detail: { mortgage: { amortizationType: 'french', annualInterestRate, monthlyPayment } },
  })
  const debts = strategyDebtsForPositions(
    positions.filter(({ balance }) => balance > 0),
    [
      model('home', 'mortgage', 2),
      model('car', 'car_loan', 6, 300),
      model('card', 'credit_card_debt', 20, 50),
    ],
  )

  it('keeps the modeled debts, excluding credit cards and debts without a model', () => {
    expect(strategyEligibleDebts(debts).map(({ id }) => id)).toEqual(['car', 'home'])
  })

  it('orders the debts by interest, highest first', () => {
    expect(strategyEligibleDebts(debts)[0].id).toBe('car')
  })

  it('leaves out a modeled debt without a payment or a balance', () => {
    const none = strategyDebtsForPositions(
      [{ id: 'car', categoryId: 'car_loan', balance: 9_000 }],
      [model('car', 'car_loan', 6, 0)],
    )
    expect(strategyEligibleDebts(none)).toEqual([])
    expect(strategyEligibleDebts([])).toEqual([])
  })

  it('describes the debts for the repayment plan', () => {
    expect(strategyDebtInput(strategyEligibleDebts(debts)[1])).toEqual({
      id: 'home',
      balance: 5_000,
      annualInterestRate: 2,
      monthlyPayment: 400,
    })
  })
})
