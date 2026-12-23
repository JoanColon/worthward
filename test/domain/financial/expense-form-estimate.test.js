import { describe, expect, it } from 'vitest'
import {
  EXPENSE_FREQUENCIES,
  buildMonthlyExpenseSchedule,
  describeExpenseQuickEstimate,
  formExpenseEstimate,
  normalizeExpenseEstimateModel,
} from '../../../functions/shared/expenses/calculations.js'

// Every frequency/distribution the expense form offers must produce a savable estimate: an invalid
// one silently disables "Save changes".
describe('expense form estimate', () => {
  const choices = [
    ...EXPENSE_FREQUENCIES.filter((frequency) => frequency !== 'irregular').map((frequency) => [
      frequency,
      'january',
    ]),
    ['yearly', 'spread'],
    ['yearly', 'irregular'],
    ['yearly', 'june'],
  ]

  it.each(choices)('normalizes %s / %s, including a zero amount', (frequency, startMonth) => {
    for (const amount of [0, 200]) {
      expect(
        normalizeExpenseEstimateModel(formExpenseEstimate(amount, frequency, startMonth)),
      ).not.toBeNull()
    }
  })

  it('stores an even yearly spread without a start month', () => {
    expect(formExpenseEstimate(200, 'yearly', 'spread')).toEqual({
      amount: 200,
      frequency: 'yearly',
    })
  })
})

describe('quick estimate of a zero amount', () => {
  it('keeps the payment month and the even spread of the estimate it inherits', () => {
    const describe = (estimate) =>
      describeExpenseQuickEstimate({
        estimate,
        monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
      })
    expect(describe({ amount: 0, frequency: 'yearly', startMonth: 'march' })).toMatchObject({
      unit: 'yearly',
      distribution: 'march',
    })
    expect(describe({ amount: 0, frequency: 'yearly' })).toMatchObject({
      unit: 'yearly',
      distribution: 'spread',
    })
  })
})
