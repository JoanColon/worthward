import { describe, expect, it } from 'vitest'
import {
  buildDebtPayoffPlan,
  orderDebtsForPayoff,
} from '../../../functions/shared/plan/debt-payoff-plan.js'

const debt = (id, balance, annualInterestRate, monthlyPayment) => ({
  id,
  balance,
  annualInterestRate,
  monthlyPayment,
})

describe('debt payoff order', () => {
  it('puts the highest interest first, then the smaller balance, then the id', () => {
    expect(
      orderDebtsForPayoff([
        debt('b', 500, 3, 50),
        debt('a', 900, 3, 50),
        debt('c', 100, 8, 50),
        debt('d', 500, 3, 50),
      ]).map(({ id }) => id),
    ).toEqual(['c', 'b', 'd', 'a'])
  })
})

describe('debt payoff plan', () => {
  it('without debts has nothing to pay', () => {
    const plan = buildDebtPayoffPlan({ monthlyExtraPayment: 100, months: 6 })
    expect(plan).toMatchObject({ order: [], allPaidMonth: null, installmentTotal: 0 })
    expect(plan.extraPayments).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('follows the regular schedule when there is no extra payment', () => {
    const plan = buildDebtPayoffPlan({ debts: [debt('a', 1_000, 0, 250)], months: 6 })
    expect(plan.debts.a.reductions).toEqual([0, 250, 500, 750, 1_000, 1_000, 1_000])
    expect(plan.debts.a.payoffMonth).toBe(4)
    expect(plan.allPaidMonth).toBe(4)
    expect(plan.extraPayments.every((value) => value === 0)).toBe(true)
  })

  it('applies the extra payment to the highest interest debt first', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('low', 10_000, 1, 200), debt('high', 10_000, 9, 200)],
      monthlyExtraPayment: 500,
      months: 3,
    })
    expect(plan.order).toEqual(['high', 'low'])
    // Month 1: the 9% debt pays 125 of principal plus the whole extra payment; the other only its
    // regular installment (200 minus 8.33 of interest).
    expect(plan.debts.high.reductions[1]).toBeCloseTo(625, 2)
    expect(plan.debts.low.reductions[1]).toBeCloseTo(191.67, 2)
    expect(plan.extraPayments.slice(0, 4)).toEqual([0, 500, 500, 500])
  })

  it('moves to the next debt in the month the first one is repaid, without losing money', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('first', 700, 5, 100), debt('second', 5_000, 0, 100)],
      monthlyExtraPayment: 500,
      months: 3,
    })
    expect(plan.debts.first.payoffMonth).toBe(2)
    // Month 2 clears the 3.35 left on the first debt and the other 496.65 goes to the second one,
    // on top of its regular installment.
    const secondMonth2 = plan.debts.second.reductions[2] - plan.debts.second.reductions[1]
    expect(secondMonth2).toBeCloseTo(596.65, 2)
    expect(plan.extraPayments[2]).toBe(500)
  })

  it('stops using the extra payment once every debt is repaid', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('a', 600, 0, 100), debt('b', 300, 0, 100)],
      monthlyExtraPayment: 400,
      months: 6,
    })
    expect(plan.allPaidMonth).toBe(2)
    // Equal interest: the smaller debt is repaid first.
    expect(plan.extraPayments).toEqual([0, 400, 200, 0, 0, 0, 0])
    expect(plan.installmentTotal).toBe(200)
    expect(plan.debts.a.reductions.at(-1)).toBe(600)
    expect(plan.debts.b.reductions.at(-1)).toBe(300)
  })

  it('reports no payoff month for the debts that are not repaid within the horizon', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('a', 100_000, 0, 100), debt('b', 100, 0, 100)],
      months: 12,
    })
    expect(plan.debts.b.payoffMonth).toBe(1)
    expect(plan.debts.a.payoffMonth).toBeNull()
    expect(plan.allPaidMonth).toBeNull()
  })

  it('charges interest on the balance before the payment', () => {
    const plan = buildDebtPayoffPlan({ debts: [debt('a', 1_200, 12, 200)], months: 1 })
    // 1% a month: 12 of interest, so 188 of the 200 payment is principal.
    expect(plan.debts.a.reductions[1]).toBeCloseTo(188, 0)
  })

  it('leaves out a debt whose installment does not cover its interest', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('bad', 1_000_000, 50, 1), debt('ok', 1_000, 0, 500)],
      monthlyExtraPayment: 100,
      months: 3,
    })
    expect(plan.order).toEqual(['ok'])
    expect(plan.failed).toEqual([{ id: 'bad', message: expect.any(String) }])
    expect(plan.installmentTotal).toBe(500)
  })

  it('records the payments of each debt until it is repaid', () => {
    const plan = buildDebtPayoffPlan({
      debts: [debt('a', 700, 0, 300)],
      monthlyExtraPayment: 100,
      months: 6,
    })
    expect(plan.debts.a.schedule).toEqual(
      [
        {
          paymentNumber: 1,
          payment: 400,
          interest: 0,
          principal: 400,
          extraPayment: 100,
          remainingBalance: 300,
        },
        {
          paymentNumber: 2,
          payment: 400,
          interest: 0,
          principal: 400,
          extraPayment: 100,
          remainingBalance: 0,
        },
      ].map((step, index) =>
        index === 1 ? { ...step, payment: 300, principal: 300, extraPayment: 0 } : step,
      ),
    )
  })

  it('ignores debts without a balance', () => {
    expect(buildDebtPayoffPlan({ debts: [debt('a', 0, 5, 100)], months: 3 }).order).toEqual([])
  })
})

describe('last contractual payment of a debt', () => {
  const loan = { ...debt('a', 10_000, 1.5, 125.48) }

  it('settles the rounding residual when the contract ends', () => {
    const plan = buildDebtPayoffPlan({
      debts: [{ ...loan, remainingPayments: 84 }],
      months: 100,
    })
    expect(plan.debts.a.payoffMonth).toBe(84)
    expect(plan.allPaidMonth).toBe(84)
  })

  it('pays one more month without the contractual term', () => {
    expect(buildDebtPayoffPlan({ debts: [loan], months: 100 }).debts.a.payoffMonth).toBe(85)
  })
})
