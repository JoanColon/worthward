import { describe, expect, it } from 'vitest'
import {
  debtInstallment,
  openDebtTracks,
  orderDebtsForPayoff,
  payExtraPrincipal,
} from '../../../functions/shared/plan/debt-payoff-plan.js'

const debt = (id, balance, annualInterestRate, monthlyPayment, extra = {}) => ({
  id,
  balance,
  annualInterestRate,
  monthlyPayment,
  ...extra,
})
/** Month in which a debt is repaid with its regular installment alone. */
function payoffMonth(track) {
  for (let month = 1; month <= 1_000; month += 1) {
    track.balance = debtInstallment(track, month).remainingBalance
    if (!track.balance) return month
  }
  return null
}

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

describe('debt tracks', () => {
  it('leaves out a debt whose installment does not cover its interest, and the repaid ones', () => {
    const { tracks, failed } = openDebtTracks([
      debt('bad', 1_000_000, 50, 1),
      debt('paid', 0, 5, 100),
      debt('ok', 1_000, 0, 500),
    ])
    expect(tracks.map(({ id }) => id)).toEqual(['ok'])
    expect(failed).toEqual([{ id: 'bad', message: expect.any(String) }])
  })

  it('charges interest on the balance before the payment', () => {
    const [track] = openDebtTracks([debt('a', 1_200, 12, 200)]).tracks
    // 1% a month: 12 of interest, so 188 of the 200 payment is principal.
    expect(debtInstallment(track, 1)).toMatchObject({ interest: 12, principal: 188 })
    expect(track.balance).toBe(1_200)
  })

  it('pays the extra principal in order, and only what is owed', () => {
    const { tracks } = openDebtTracks([debt('low', 1_000, 1, 100), debt('high', 300, 9, 100)])
    expect(payExtraPrincipal(tracks, 500)).toBe(500)
    expect(tracks.map(({ id, balance }) => [id, balance])).toEqual([
      ['high', 0],
      ['low', 800],
    ])
    expect(payExtraPrincipal(tracks, 5_000)).toBe(800)
    expect(debtInstallment(tracks[0], 2)).toBeNull()
  })

  it('settles the rounding residual in the last contractual payment', () => {
    const loan = debt('a', 10_000, 1.5, 125.48)
    const first = (value) => openDebtTracks([value]).tracks[0]
    expect(payoffMonth(first({ ...loan, remainingPayments: 84 }))).toBe(84)
    expect(payoffMonth(first(loan))).toBe(85)
  })
})
