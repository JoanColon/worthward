/**
 * Every loan category shares the mortgage's model, links and calculations. What differs is declared
 * in the taxonomy: the expense that can be its installment and the asset it can finance.
 */
import { describe, expect, it } from 'vitest'
import { assertAdvancedModelAccess } from '../../functions/features/financial-model/access.js'
import { validatedCanonicalItem } from '../../functions/features/financial-model/canonical.js'
import {
  assertLinkedMortgage,
  syncMortgageAssetRelation,
  syncMortgageExpenseRelation,
  synchronizeExpenseCandidate,
} from '../../functions/features/financial-model/relations.js'
import {
  FINANCIAL_LINK_TYPES as LINKS,
  counterpartRole,
  financialLinkTypesForItem,
  linkCandidates,
  snapshotLinkFields,
} from '../../functions/shared/financial-links/index.js'
import { liabilityCategories } from '../../functions/shared/liabilities/categories.js'
import {
  calculateManagedValuesAt,
  calculatePositionsAt,
  isLiabilityPaymentDueInMonth,
} from '../../functions/shared/positions/position-calculations.js'
import { buildPositionMonth } from '../../functions/shared/positions/month-builders.js'
import { calculateDebtPayoffImpact } from '../../src/domain/financial/debt-payoff.js'

const loanCategories = liabilityCategories.filter(({ loan }) => loan).map(({ id }) => id)
const otherLoans = loanCategories.filter((id) => id !== 'mortgage')
const ownership = { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] }
const pro = { entitlement: { tier: 'pro', expiresAt: new Date('2099-01-01') } }
const free = { entitlement: null }
const model = {
  schemaVersion: 2,
  originalPrincipal: 12_000,
  annualInterestRate: 0,
  monthlyPayment: 500,
  startDate: '2025-01-15',
  termMonths: 24,
  amortizationType: 'french',
  fixedRate: true,
  balanceAnchor: { amount: 10_000, date: '2026-01-15' },
}
const loan = (categoryId, changes = {}) => ({
  id: categoryId,
  categoryId,
  subcategoryId: categoryId,
  itemName: categoryId,
  notes: '',
  balance: 10_000,
  valueSource: 'model',
  entryMode: 'detailed',
  ownership,
  detail: { mortgage: model },
  ...changes,
})
const payment = (categoryId, changes = {}) => {
  const role = liabilityCategories.find(({ id }) => id === categoryId).loan.payment
  return {
    id: `payment-${categoryId}`,
    ...role,
    itemName: 'Installment',
    entryMode: 'detailed',
    estimate: { amount: 111, frequency: 'monthly' },
    ownership,
    ...changes,
  }
}
const asset = (categoryId, subcategoryId, changes = {}) => ({
  id: subcategoryId,
  categoryId,
  subcategoryId,
  ...changes,
})
const snapshot = (items) => ({
  docs: items.map(({ id, ...data }) => ({ id, data: () => data, ref: { id } })),
})
const transaction = () => {
  const writes = []
  const record = (ref, data) => writes.push({ id: ref.id, data })
  return { writes, set: record, update: record }
}

describe('loan taxonomy', () => {
  it('gives a loan model to every amortizing category and none to credit cards', () => {
    expect(loanCategories).toEqual([
      'mortgage',
      'car_loan',
      'student_loan',
      'personal_loan',
      'other_debt',
    ])
  })
})

describe.each(loanCategories)('%s model', (categoryId) => {
  const item = loan(categoryId)

  it('is validated and controls the balance', () => {
    const { id: _id, ...document } = item
    expect(validatedCanonicalItem('liabilities', document).valueSource).toBe('model')
    expect(() =>
      validatedCanonicalItem('liabilities', {
        ...document,
        detail: { mortgage: { ...model, monthlyPayment: 0 } },
      }),
    ).toThrow('A valid monthly payment is required')
  })

  it('amortizes the balance on its own', () => {
    const { liabilities } = calculatePositionsAt({
      liabilities: [item],
      asOfDate: '2026-07-16',
    })
    expect(liabilities[0].balance).toBe(7_000)
  })

  it('is valued when a month closes', () => {
    const values = calculateManagedValuesAt({
      liabilities: [item],
      asOfDate: '2026-07-16',
      workspaceEntitlement: pro.entitlement,
    })
    expect(values.liabilities[categoryId]).toBe(7_000)
  })

  it('stays manual when the user takes over the balance', () => {
    const { liabilities } = calculatePositionsAt({
      liabilities: [{ ...item, valueSource: 'manual' }],
      asOfDate: '2026-07-16',
    })
    expect(liabilities[0].balance).toBe(10_000)
  })

  it('knows the months with a contractual payment', () => {
    expect(isLiabilityPaymentDueInMonth(item, 2026, 5, pro.entitlement)).toBe(true)
    expect(isLiabilityPaymentDueInMonth(item, 2030, 5, pro.entitlement)).toBe(false)
  })

  it('produces a payoff projection with history and progress', () => {
    const payoff = calculateDebtPayoffImpact({
      liability: item,
      extraMonthlyPayment: 500,
      asOfDate: '2026-01-15',
    })
    expect(payoff.originalPrincipal).toBe(12_000)
    expect(payoff.progress).toBeGreaterThan(0)
    expect(payoff.accelerated.remainingPayments).toBe(10)
  })

  it('records its original principal in the month', () => {
    const month = buildPositionMonth({ [categoryId]: { enabled: true } },
      [item],
      "balance",
    )
    const recorded = month.categories[categoryId].subcategories[categoryId].items[categoryId]
    expect(recorded.originalPrincipal).toBe(12_000)
  })

  it('needs Pro to add the model or to change the balance it controls', () => {
    const plain = { ...item, detail: null, valueSource: 'manual' }
    const denied = 'does not allow'
    expect(() => assertAdvancedModelAccess(free, { previous: plain, item })).toThrow(denied)
    expect(() =>
      assertAdvancedModelAccess(free, { previous: item, item: { ...item, balance: 1 } }),
    ).toThrow(denied)
    expect(() => assertAdvancedModelAccess(free, { previous: item, item })).not.toThrow()
    expect(() => assertAdvancedModelAccess(pro, { previous: plain, item })).not.toThrow()
  })

  it('accepts its own installment expense', () => {
    const expense = payment(categoryId, { liabilityId: categoryId })
    expect(() => assertLinkedMortgage('expenses', [], expense, null, [item])).not.toThrow()
    expect(financialLinkTypesForItem('expenses', expense)).toEqual([LINKS.MORTGAGE_PAYMENT])
    expect(
      linkCandidates(LINKS.MORTGAGE_PAYMENT, 'liabilities', item, {
        expenses: loanCategories.map((id) => payment(id)),
      }).map(({ id }) => id),
    ).toEqual([`payment-${categoryId}`])
  })

  it('syncs the installment with the model payment', () => {
    const expense = payment(categoryId, { liabilityId: categoryId, mortgagePaymentSync: true })
    synchronizeExpenseCandidate('expenses', expense, [item], null, pro)
    expect(expense.estimate).toEqual({ amount: 500, frequency: 'monthly' })
  })

  it('links the installment from the loan side without touching its amount', () => {
    const writer = transaction()
    syncMortgageExpenseRelation(
      writer,
      snapshot([payment(categoryId)]),
      item,
      categoryId,
      'a',
      { relationProvided: true, selectedExpenseId: `payment-${categoryId}`, workspace: pro },
    )
    expect(writer.writes[0].data).toMatchObject({
      liabilityId: categoryId,
      mortgagePaymentSync: false,
      estimate: { amount: 111, frequency: 'monthly' },
    })
  })
})

describe('links that do not fit the loan', () => {
  it.each(otherLoans)('refuses the mortgage payment as the installment of %s', (categoryId) => {
    const expense = payment('mortgage', { liabilityId: categoryId })
    expect(() => assertLinkedMortgage('expenses', [], expense, null, [loan(categoryId)])).toThrow(
      'cannot be linked to this type of loan',
    )
    expect(() =>
      syncMortgageExpenseRelation(
        transaction(),
        snapshot([payment('mortgage')]),
        loan(categoryId),
        categoryId,
        'a',
        { relationProvided: true, selectedExpenseId: 'payment-mortgage', workspace: pro },
      ),
    ).toThrow('cannot be the payment of this type of loan')
  })

  it.each([
    ['car_loan', asset('real_estate', 'primary_home')],
    ['car_loan', asset('vehicle_valuable', 'collectible')],
    ['mortgage', asset('vehicle_valuable', 'vehicle')],
    ['personal_loan', asset('vehicle_valuable', 'vehicle')],
  ])('refuses to finance with %s the asset %o', (categoryId, financed) => {
    expect(() =>
      syncMortgageAssetRelation(
        transaction(),
        snapshot([financed]),
        loan(categoryId),
        categoryId,
        'a',
        true,
        financed.id,
        {},
      ),
    ).toThrow('cannot be linked to this type of loan')
  })

  it('links a vehicle to a car loan', () => {
    const writer = transaction()
    syncMortgageAssetRelation(
      writer,
      snapshot([asset('vehicle_valuable', 'vehicle')]),
      loan('car_loan'),
      'car_loan',
      'a',
      true,
      'vehicle',
      {},
    )
    expect(writer.writes[0].data.mortgageLiabilityId).toBe('car_loan')
  })

  it('refuses a link to credit card debt', () => {
    const card = loan('credit_card_debt', { detail: null, valueSource: 'manual' })
    const expense = payment('personal_loan', { liabilityId: 'credit_card_debt' })
    expect(() => assertLinkedMortgage('expenses', [], expense, null, [card])).toThrow(
      'The linked loan does not exist',
    )
  })
})

describe('credit card debt', () => {
  const { id: _id, ...card } = loan('credit_card_debt', { valueSource: 'manual' })

  it('cannot carry a loan model', () => {
    expect(() => validatedCanonicalItem('liabilities', card)).toThrow(
      'does not support a loan model',
    )
  })

  it('has a manual balance and no links', () => {
    expect(validatedCanonicalItem('liabilities', { ...card, detail: null }).valueSource).toBe(
      'manual',
    )
    expect(financialLinkTypesForItem('liabilities', card)).toEqual([])
  })
})

describe('link presentation', () => {
  it.each(['car_loan', 'mortgage'])('offers asset and installment on %s', (categoryId) => {
    expect(financialLinkTypesForItem('liabilities', loan(categoryId))).toEqual([
      LINKS.PROPERTY_MORTGAGE,
      LINKS.MORTGAGE_PAYMENT,
    ])
  })

  it.each(['personal_loan', 'student_loan', 'other_debt'])(
    'offers only the installment on %s',
    (categoryId) => {
      expect(financialLinkTypesForItem('liabilities', loan(categoryId))).toEqual([
        LINKS.MORTGAGE_PAYMENT,
      ])
    },
  )

  it('names the counterparts after the type of loan', () => {
    expect(counterpartRole(LINKS.PROPERTY_MORTGAGE, 'liabilities', loan('mortgage'))).toBe(
      'property',
    )
    expect(counterpartRole(LINKS.PROPERTY_MORTGAGE, 'liabilities', loan('car_loan'))).toBe(
      'vehicle',
    )
    expect(
      counterpartRole(LINKS.PROPERTY_MORTGAGE, 'assets', asset('vehicle_valuable', 'vehicle')),
    ).toBe('loan')
    expect(counterpartRole(LINKS.MORTGAGE_PAYMENT, 'expenses', payment('mortgage'))).toBe(
      'mortgage',
    )
    expect(counterpartRole(LINKS.MORTGAGE_PAYMENT, 'expenses', payment('student_loan'))).toBe(
      'loan',
    )
  })
})

describe('snapshots saved before these links existed', () => {
  it('only record the reference of a vehicle or a new installment once the item carries it', () => {
    expect(snapshotLinkFields('assets', asset('vehicle_valuable', 'vehicle'))).toEqual({})
    expect(
      snapshotLinkFields('assets', asset('vehicle_valuable', 'vehicle', { mortgageLiabilityId: 'car' })),
    ).toEqual({ mortgageLiabilityId: 'car' })
    expect(snapshotLinkFields('expenses', payment('personal_loan'))).toEqual({})
    expect(snapshotLinkFields('assets', asset('real_estate', 'land'))).toEqual({
      mortgageLiabilityId: null,
    })
    expect(snapshotLinkFields('expenses', payment('mortgage'))).toEqual({
      liabilityId: null,
      mortgagePaymentSync: false,
    })
  })

  it('do not gain an original principal for a loan without a model', () => {
    const plain = loan('car_loan', { detail: null, valueSource: 'manual' })
    const month = buildPositionMonth({ car_loan: { enabled: true } },
      [plain],
      "balance",
    )
    expect(month.categories.car_loan.subcategories.car_loan.items.car_loan).not.toHaveProperty(
      'originalPrincipal',
    )
  })
})
