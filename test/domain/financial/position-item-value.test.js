import { describe, expect, it } from 'vitest'
import { buildAnnualPlan } from '../../../functions/shared/positions/annual-plan.js'
import {
  financialYearCategoryItemCount,
  financialYearMonthItemValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { moneyForOwnershipScope } from '../../../functions/shared/core/ownership.js'
import {
  withEffectiveAsset,
  withEffectiveLiability,
} from '../../../src/domain/financial/effective-positions.js'

const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'member-a', percentage: 33.333 },
    { memberId: 'member-b', percentage: 66.667 },
  ],
}
const flat = {
  id: 'flat',
  categoryId: 'real_estate',
  subcategoryId: 'primary_home',
  itemName: 'Flat',
  currentValue: 100_001.01,
  valueSource: 'model',
  ownership: shared,
  detail: {
    realEstate: {
      schemaVersion: 2,
      purchasePrice: 100_000,
      purchaseDate: '2020-01-01',
      annualAppreciationRate: 10,
    },
  },
}
const loan = {
  id: 'loan',
  categoryId: 'mortgage',
  subcategoryId: 'mortgage',
  itemName: 'Loan',
  balance: 90_000.01,
  valueSource: 'model',
  ownership: shared,
  detail: {
    mortgage: {
      schemaVersion: 2,
      originalPrincipal: 120_000,
      annualInterestRate: 3,
      monthlyPayment: 800,
      startDate: '2024-01-01',
      termMonths: 240,
      amortizationType: 'french',
      fixedRate: true,
      balanceAnchor: { amount: 120_000, date: '2024-01-01' },
    },
  },
}
const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }

// L2 of Assets and Liabilities reads the projected item; it must be the effective value, by member.
describe('projected item value of positions', () => {
  const context = { asOfDate: '2026-12-08', workspaceEntitlement: pro }
  const plan = buildAnnualPlan({
    year: 2026,
    ...context,
    config: {
      assets: { categories: { real_estate: { enabled: true } } },
      liabilities: { categories: { mortgage: { enabled: true } } },
    },
    assets: [flat],
    liabilities: [loan],
  })

  it.each(['all', 'member-a', 'member-b'])(
    'equals the effective value of a modeled asset for %s',
    (memberId) => {
      const effective = withEffectiveAsset(flat, context)
      expect(effective.currentValue).not.toBe(flat.currentValue)
      expect(financialYearMonthItemValue(plan, '12', 'assets', 'flat', memberId)).toBe(
        moneyForOwnershipScope(effective.currentValue, flat.ownership, memberId),
      )
    },
  )

  it.each(['all', 'member-a', 'member-b'])(
    'equals the effective balance of a modeled liability for %s',
    (memberId) => {
      const effective = withEffectiveLiability(loan, context)
      expect(effective.balance).not.toBe(loan.balance)
      expect(financialYearMonthItemValue(plan, '12', 'liabilities', 'loan', memberId)).toBe(
        moneyForOwnershipScope(effective.balance, loan.ownership, memberId),
      )
    },
  )
})

// The Income overview counts the items of the current month; it relies on every month listing them.
describe('income items in the plan', () => {
  it('lists every item in every month, including those without income that month', () => {
    const item = (id, calculation) => ({
      id,
      categoryId: 'business',
      subcategoryId: 'freelance',
      itemName: id,
      calculation,
      ownership: shared,
    })
    const plan = buildAnnualPlan({
      year: 2026,
      asOfDate: '2026-12-08',
      config: { income: { categories: { business: { enabled: true } } } },
      income: [
        item('regular', { mode: 'recurring', amount: 100, frequency: 'monthly' }),
        item('once', { mode: 'one_time', amount: 500, month: 'march' }),
      ],
    })
    for (const month of Object.keys(plan.months)) {
      expect(financialYearCategoryItemCount(plan, 'income', 'business', month)).toBe(2)
    }
  })
})
