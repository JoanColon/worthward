/**
 * Freedom reads gross Available Wealth (docs/plans/active/unify-freedom-available-wealth.md). These
 * tests started as the phase 1 characterization of the net criterion; the ones that fixed it were
 * rewritten on purpose when Freedom stopped subtracting liabilities. The Debt payments audit tests
 * are unchanged: that behavior is not part of the change.
 */
import { describe, expect, it } from 'vitest'
import { availableWealthAt } from '../../../functions/shared/positions/available-wealth.js'
import { buildStrategySimulation } from '../../../src/domain/financial/strategy-projection.js'
import {
  buildStrategyStartingPosition,
  availableWealthOfPoint,
  simulateAllocationStrategy,
  resolveFreedInstallments,
  strategyMonthlyCosts,
  sumFreedomInvestableBalances,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
import { buildSimplePositionItem } from '../../../functions/shared/positions/simple-estimate.js'
import { strategyDebtsForPositions } from '../../../src/domain/financial/calculation-context.js'
import { buildFinancialYearFixture } from '../../support/financial-year-fixture.js'

const ownership = {
  mode: 'shared',
  shares: [
    { memberId: 'member-a', percentage: 60 },
    { memberId: 'member-b', percentage: 40 },
  ],
}

const position = (id, categoryId, subcategoryId, value, field = 'currentValue', extra = {}) => ({
  id,
  categoryId,
  subcategoryId,
  itemName: id,
  notes: '',
  [field]: value,
  ownership,
  ...extra,
})

const enabled = (...ids) => ({
  categories: Object.fromEntries(ids.map((id) => [id, { enabled: true }])),
})

function yearWith(assets, liabilities = []) {
  return buildFinancialYearFixture(
    {},
    {
      year: 2026,
      config: {
        assets: enabled('cash', 'investment', 'real_estate', 'business'),
        liabilities: enabled('mortgage', 'car_loan', 'credit_card_debt'),
      },
      assets,
      liabilities,
      sections: ['assets', 'liabilities'],
    },
  )
}

/** Gross Freedom assets the way the strategy projection reads the same month. */
function strategyGross(year, memberId) {
  const { cash, investmentBalances } = buildStrategyStartingPosition(year, '01', memberId)
  return cash + sumFreedomInvestableBalances(investmentBalances)
}

describe('Freedom assets: availableWealthAt and the strategy starting position', () => {
  // One asset in every subcategory of every asset category, each with a different value.
  const everySubcategory = [
    ['current_account', 'cash', 1],
    ['savings_account', 'cash', 2],
    ['joint_account', 'cash', 4],
    ['emergency_fund', 'cash', 8],
    ['cash_other', 'cash', 16],
    ['brokerage', 'investment', 32],
    ['pension', 'investment', 64],
    ['bonds', 'investment', 128],
    ['crypto', 'investment', 256],
    ['precious_metals', 'investment', 512],
    ['investment_other', 'investment', 1_024],
    ['primary_home', 'real_estate', 2_048],
    ['rental_property', 'real_estate', 4_096],
    ['land', 'real_estate', 8_192],
    ['real_estate_other', 'real_estate', 16_384],
    ['private_business', 'business', 32_768],
    ['business_other', 'business', 65_536],
  ].map(([subcategoryId, categoryId, value]) =>
    position(subcategoryId, categoryId, subcategoryId, value),
  )
  const year = yearWith(everySubcategory)

  it('counts the same assets in both classifiers, for every scope', () => {
    for (const memberId of ['all', 'member-a', 'member-b']) {
      expect(strategyGross(year, memberId)).toBeCloseTo(
        availableWealthAt(year, '01', { memberId }),
        2,
      )
    }
  })

  it('counts cash, investments and the three investment real estate subcategories only', () => {
    // 1+2+4+8+16 cash, 32..1024 investments, rental + land + real_estate_other.
    const counted = 31 + 2_016 + 4_096 + 8_192 + 16_384
    expect(availableWealthAt(year, '01')).toBe(counted)
  })

  it('leaves out the primary home and the business categories', () => {
    const withoutExcluded = yearWith(
      everySubcategory.filter(
        ({ subcategoryId }) =>
          !['primary_home', 'private_business', 'business_other'].includes(subcategoryId),
      ),
    )
    expect(availableWealthAt(withoutExcluded, '01')).toBe(availableWealthAt(year, '01'))
  })

  it('applies the ownership share of each member', () => {
    const total = availableWealthAt(year, '01')
    expect(availableWealthAt(year, '01', { memberId: 'member-a' })).toBeCloseTo(total * 0.6, 2)
    expect(availableWealthAt(year, '01', { memberId: 'member-b' })).toBeCloseTo(total * 0.4, 2)
  })

  it('counts a Simple estimate of every category in both classifiers', () => {
    // A Simple estimate is stored in the last subcategory of its category; all of them are mapped.
    const simple = ['cash', 'investment', 'real_estate'].map((categoryId, index) => ({
      id: `simple-${categoryId}`,
      ...buildSimplePositionItem('assets', categoryId, { value: 1_000 * (index + 1), ownership }),
    }))
    const simpleYear = yearWith(simple)
    expect(availableWealthAt(simpleYear, '01')).toBe(6_000)
    expect(strategyGross(simpleYear, 'all')).toBe(6_000)
  })

  it('TODAY counts a Simple real estate estimate as investment real estate (real_estate_other)', () => {
    const simpleYear = yearWith([
      {
        id: 'simple-real-estate',
        ...buildSimplePositionItem('assets', 'real_estate', { value: 300_000, ownership }),
      },
    ])
    expect(availableWealthAt(simpleYear, '01')).toBe(300_000)
  })
})

describe('Freedom assets: liabilities are not subtracted', () => {
  const homeMortgage = position('m-home', 'mortgage', 'mortgage', 250_000, 'balance')
  const rentalMortgage = position('m-rental', 'mortgage', 'mortgage', 120_000, 'balance')
  const carLoan = position('car', 'car_loan', 'car_loan', 9_000, 'balance')
  const card = position('card', 'credit_card_debt', 'credit_card_debt', 2_000, 'balance')
  const assets = [
    position('cash', 'cash', 'savings_account', 20_000),
    position('fund', 'investment', 'brokerage', 100_000),
    position('home', 'real_estate', 'primary_home', 300_000, 'currentValue', {
      mortgageLiabilityId: 'm-home',
    }),
    position('rental', 'real_estate', 'rental_property', 200_000, 'currentValue', {
      mortgageLiabilityId: 'm-rental',
    }),
  ]
  const gross = 320_000

  it('subtracts no liability: mortgages, loans and cards leave it unchanged', () => {
    const year = yearWith(assets, [homeMortgage, rentalMortgage, carLoan, card])
    expect(availableWealthAt(year, '01')).toBe(gross)
    expect(availableWealthAt(yearWith(assets), '01')).toBe(gross)
  })

  it('does not change when only a liability changes', () => {
    const before = availableWealthAt(yearWith(assets, [carLoan]), '01')
    const after = availableWealthAt(
      yearWith(assets, [position('car', 'car_loan', 'car_loan', 4_000, 'balance')]),
      '01',
    )
    expect(after).toBe(before)
  })

  it('is never below the net figure Freedom used before, so no achieved milestone is lost', () => {
    // Before: eligible assets minus every liability except the primary-home mortgage.
    const previousNet = gross - 120_000 - 9_000 - 2_000
    const year = yearWith(assets, [homeMortgage, rentalMortgage, carLoan, card])
    expect(availableWealthAt(year, '01')).toBeGreaterThanOrEqual(previousNet)
  })

  it('stays positive when the debts exceed the assets', () => {
    const year = yearWith([position('cash', 'cash', 'savings_account', 1_000)], [carLoan])
    expect(availableWealthAt(year, '01')).toBe(1_000)
  })

  it('does not change with the Net Worth definition: assets minus liabilities stays net', () => {
    // Net Worth is read from the month totals, not from availableWealthAt.
    const year = yearWith(assets, [homeMortgage, rentalMortgage, carLoan, card])
    const total = (section) =>
      Object.values(year.months['01'][section].categories).reduce(
        (sum, { subcategories }) =>
          sum + Object.values(subcategories).reduce((acc, { total: value }) => acc + value, 0),
        0,
      )
    expect(total('assets') - total('liabilities')).toBe(620_000 - 381_000)
  })
})

describe('Freedom projection', () => {
  const year = yearWith(
    [
      position('cash', 'cash', 'savings_account', 20_000),
      position('fund', 'investment', 'brokerage', 100_000),
      position('rental', 'real_estate', 'rental_property', 200_000),
      position('home', 'real_estate', 'primary_home', 300_000),
    ],
    [position('car', 'car_loan', 'car_loan', 9_000, 'balance')],
  )
  const monthZero = (memberId) => {
    const { input } = buildStrategySimulation({
      financialYear: year,
      month: '01',
      memberId,
      scenario: { allocation: { cash: 20, invest: 80, debt: 0 }, horizonYears: 1 },
      asOfDate: '2026-01-15',
    })
    return availableWealthOfPoint(simulateAllocationStrategy(input).strategy.monthlyPoints[0])
  }

  it.each(['all', 'member-a', 'member-b'])(
    'starts at the Available Wealth of the recorded month (%s)',
    (memberId) => {
      expect(monthZero(memberId)).toBeCloseTo(availableWealthAt(year, '01', { memberId }), 2)
    },
  )

  it('is the gross cash plus Freedom investments of a point and never negative', () => {
    expect(availableWealthOfPoint({ cash: 20_000, investableValue: 300_000 })).toBe(320_000)
    expect(availableWealthOfPoint({ cash: -5, investableValue: 2 })).toBe(0)
  })
})

describe('Settings > Debt payments: audit', () => {
  const debt = (id, balance, monthlyPayment, extra = {}) => ({
    id,
    balance,
    annualInterestRate: 0,
    monthlyPayment,
    ...extra,
  })
  const plan = (debts, months, monthlyExtraPayment = 0) =>
    buildDebtPayoffPlan({ debts, months, monthlyExtraPayment })

  it('releases the installments the month after the LAST modeled debt is repaid', () => {
    const debtPlan = plan([debt('a', 300, 100), debt('b', 600, 100)], 24)
    expect(debtPlan.allPaidMonth).toBe(6)
    expect(
      resolveFreedInstallments({
        debtPlan,
        mode: 'save',
        monthlyCost: 1_000,
        savingsCapacity: 500,
      }),
    ).toEqual({ fromMonth: 7, monthlyCostReduction: 200, monthlySavings: 200 })
  })

  it('keeps the whole installment of a debt repaid earlier until every debt is repaid', () => {
    // Debt "a" is repaid in month 3, but its 100 stay in Cost of Life until month 6 (approved policy).
    const debtPlan = plan([debt('a', 300, 100), debt('b', 600, 100)], 24)
    const releases = resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 1_000 })
    const costs = strategyMonthlyCosts({
      monthlyCost: 1_000,
      freedInstallments: releases,
      months: 8,
    })
    expect(costs).toEqual([1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 800, 800])
  })

  it('does not release anything when the last debt is repaid in the final month of the horizon', () => {
    const debtPlan = plan([debt('a', 600, 100)], 6)
    expect(debtPlan.allPaidMonth).toBe(6)
    const releases = resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 1_000 })
    expect(releases.fromMonth).toBe(7)
    const costs = strategyMonthlyCosts({
      monthlyCost: 1_000,
      freedInstallments: releases,
      months: 6,
    })
    expect(costs.every((cost) => cost === 1_000)).toBe(true)
  })

  it('releases nothing when the last debt is repaid after the horizon', () => {
    const debtPlan = plan([debt('a', 600, 100)], 5)
    expect(debtPlan.allPaidMonth).toBeNull()
    expect(resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 1_000 })).toBeNull()
  })

  it('has no installments to release without modeled debt, in either mode', () => {
    const debtPlan = plan([], 12)
    for (const mode of ['save', 'spend']) {
      expect(resolveFreedInstallments({ debtPlan, mode, monthlyCost: 1_000 })).toBeNull()
    }
  })

  it('never releases in spend mode and leaves Cost of Life unchanged', () => {
    const debtPlan = plan([debt('a', 300, 100)], 12)
    expect(resolveFreedInstallments({ debtPlan, mode: 'spend', monthlyCost: 1_000 })).toBeNull()
  })

  it('first covers a savings deficit with the released installments', () => {
    const debtPlan = plan([debt('a', 300, 300)], 12)
    expect(
      resolveFreedInstallments({
        debtPlan,
        mode: 'save',
        monthlyCost: 1_000,
        savingsCapacity: -200,
      }).monthlySavings,
    ).toBe(100)
  })

  it('FINDING: the reduction is capped at Cost of Life but never checks that the installment was in it', () => {
    // `installmentTotal` comes from the debt model alone. When the installment is not recorded in
    // the expenses of the month (no linked expense), Cost of Life drops by money it never included.
    const debtPlan = plan([debt('a', 300, 800)], 12)
    const release = resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 1_000 })
    expect(release.monthlyCostReduction).toBe(800)
    // With a Cost of Life that cannot contain the installment, the cap hides the mismatch only
    // partly: it never goes below zero but still removes more than was there.
    expect(
      resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 500 }).monthlyCostReduction,
    ).toBe(500)
  })

  it('leaves a debt that cannot be amortized out of the plan, so it releases nothing', () => {
    const debtPlan = plan([debt('a', 100_000, 10, { annualInterestRate: 12 })], 24)
    expect(debtPlan.failed).toHaveLength(1)
    expect(debtPlan.allPaidMonth).toBeNull()
    expect(resolveFreedInstallments({ debtPlan, mode: 'save', monthlyCost: 1_000 })).toBeNull()
  })

  it('scopes the installment of a modeled debt by ownership, like its balance', () => {
    const model = {
      id: 'loan',
      ownership,
      detail: { mortgage: { monthlyPayment: 1_000, originalPrincipal: 50_000 } },
    }
    const positions = [{ id: 'loan', balance: 20_000 }]
    const installment = (memberId) =>
      strategyDebtsForPositions(positions, [model], memberId)[0].detail.mortgage.monthlyPayment
    expect(installment('all')).toBe(1_000)
    expect(installment('member-a')).toBeCloseTo(600, 2)
    expect(installment('member-b')).toBeCloseTo(400, 2)
  })
})
