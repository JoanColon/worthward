import { describe, expect, it } from 'vitest'
import { buildStrategyStartingPosition } from '../../../functions/shared/plan/strategy-simulation.js'
import { calculatePositionBreakdown } from '../../../functions/shared/positions/breakdown.js'
import { buildPositionMonth } from '../../../functions/shared/positions/month-builders.js'
import { buildSimplePositionItem } from '../../../functions/shared/positions/simple-estimate.js'

const ownership = { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] }
const categories = {
  cash: { enabled: true },
  investment: { enabled: true },
  real_estate: { enabled: true },
  business: { enabled: true },
}
const startingPosition = (items) =>
  buildStrategyStartingPosition(
    {
      months: { '03': { assets: buildPositionMonth(categories, items, 'currentValue') } },
    },
    '03',
  )
const simple = (id, categoryId, value) => ({
  id,
  ...buildSimplePositionItem('assets', categoryId, { value, ownership }),
})

describe('Strategy starting position from simple estimates', () => {
  it('counts every simple estimate once, in the type of its generic subcategory', () => {
    const position = startingPosition([
      simple('c', 'cash', 1000),
      simple('i', 'investment', 2000),
      simple('r', 'real_estate', 30_000),
      simple('b', 'business', 4000),
    ])
    expect(position.cash).toBe(1000)
    expect(position.investmentBalances).toMatchObject({
      other: 2000,
      realEstate: 30_000,
      businessEquity: 4000,
    })
    expect(position.investmentTotal).toBe(36_000)
  })

  it('keeps the total identical before and after a breakdown, without counting the origin twice', () => {
    const origin = simple('i', 'investment', 2000)
    const before = startingPosition([origin])
    const added = {
      id: 'n',
      categoryId: 'investment',
      subcategoryId: 'brokerage',
      itemName: 'Fund',
      currentValue: 500,
      ownership,
    }
    const preview = calculatePositionBreakdown('assets', origin, [added])
    const residual = {
      ...origin,
      currentValue: preview.remaining,
      entryMode: 'detailed',
      isUnclassified: true,
      unclassifiedLevel: 'category',
    }
    const after = startingPosition([residual, added])
    expect(after.investmentTotal).toBe(before.investmentTotal)
    expect(after.investmentBalances).toMatchObject({ stockMarket: 500, other: 1500 })
  })

  it('does not count a stored empty residual', () => {
    const empty = {
      ...simple('i', 'investment', 0),
      isUnclassified: true,
      unclassifiedLevel: 'category',
    }
    expect(
      startingPosition([
        empty,
        { ...empty, id: 'x', subcategoryId: 'brokerage', isUnclassified: false, currentValue: 700 },
      ]).investmentTotal,
    ).toBe(700)
  })
})
