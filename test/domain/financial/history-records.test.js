import { describe, expect, it } from 'vitest'
import { correctableMonths, historyItems } from '../../../src/domain/financial/history-records.js'

const doc = {
  year: 2026,
  months: {
    '03': { positionStatus: 'closed' },
    '06': { positionStatus: undefined },
    '09': { positionStatus: 'current' },
    10: {
      positionStatus: 'closed',
      expenses: {
        categories: {
          housing: {
            subcategories: {
              rent: {
                items: {
                  rent: {
                    itemName: 'Rent',
                    estimated: 900,
                    effective: 900,
                    actual: null,
                    source: 'model',
                  },
                  food: {
                    itemName: 'Food',
                    estimated: 200,
                    effective: 250,
                    actual: 250,
                    source: 'tracked',
                  },
                },
              },
            },
          },
        },
      },
      assets: {
        categories: {
          cash: { subcategories: { acc: { items: { a: { itemName: 'Account', total: 100 } } } } },
        },
      },
    },
    12: { positionStatus: 'closed' },
  },
}

describe('historical record helpers', () => {
  it('offers only closed months before the calendar month, newest first', () => {
    expect(correctableMonths([doc], '2026-12')).toEqual(['2026-10', '2026-03'])
    expect(correctableMonths([doc], '2026-03')).toEqual([])
  })

  it('lists items with Tracker-owned expenses marked as reconciled', () => {
    const expenses = historyItems([doc], '2026-10', 'expenses')
    expect(expenses.find(({ id }) => id === 'rent')).toMatchObject({
      value: 900,
      editValue: 900,
      reconciled: false,
    })
    expect(expenses.find(({ id }) => id === 'food')).toMatchObject({ value: 250, reconciled: true })
    expect(historyItems([doc], '2026-10', 'assets')).toMatchObject([
      { id: 'a', name: 'Account', value: 100, reconciled: false },
    ])
    expect(historyItems([doc], '2026-09', 'assets')).toEqual([])
  })
})
