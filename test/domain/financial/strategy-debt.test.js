import { describe, expect, it } from 'vitest'
import {
  strategyDebtInput,
  strategyDebtsForPositions,
  strategyEligibleDebts,
} from '../../../src/domain/financial/calculation-context.js'

const ownership = {
  mode: 'shared',
  shares: [
    { memberId: 'member-a', percentage: 60 },
    { memberId: 'member-b', percentage: 40 },
  ],
}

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

  it('leaves out a debt whose installment does not cover its interest', () => {
    const debts = strategyDebtsForPositions(
      [{ id: 'car', categoryId: 'car_loan', balance: 100_000 }],
      [model('car', 'car_loan', 30, 100)],
    )
    expect(strategyEligibleDebts(debts)).toEqual([])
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
